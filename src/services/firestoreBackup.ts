import {
    DocumentReference,
    Timestamp,
    collection,
    doc,
    getDocs,
    writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
    FIRESTORE_COLLECTIONS,
    clearListedCollections,
} from './clearFirestore';

export const BACKUP_VERSION = 1;
export const RESTORE_CONFIRM_PHRASE = 'ВОССТАНОВИТЬ';

const TS_MARK = '__fsTimestamp';
const BATCH_LIMIT = 450;

export type BackupSubDoc = {
    id: string;
    data: Record<string, unknown>;
};

export type BackupDoc = {
    id: string;
    data: Record<string, unknown>;
    subcollections?: Record<string, BackupSubDoc[]>;
};

export type FirestoreBackup = {
    version: number;
    exportedAt: string;
    collections: Record<string, BackupDoc[]>;
};

export type BackupProgress = {
    collection: string;
    phase: 'delete' | 'write';
    count: number;
};

const isTimestamp = (value: unknown): value is Timestamp => {
    if (value instanceof Timestamp) return true;
    if (!value || typeof value !== 'object') return false;
    const ts = value as { toDate?: () => Date; seconds?: number; nanoseconds?: number };
    return (
        typeof ts.toDate === 'function' &&
        typeof ts.seconds === 'number' &&
        typeof ts.nanoseconds === 'number'
    );
};

const isMarkedTimestamp = (
    value: unknown
): value is { seconds: number; nanoseconds: number } => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const rec = value as Record<string, unknown>;
    return (
        rec[TS_MARK] === true &&
        typeof rec.seconds === 'number' &&
        typeof rec.nanoseconds === 'number'
    );
};

/** Готовит значение к JSON: Timestamp становится помеченным объектом. */
export const serializeBackupValue = (value: unknown): unknown => {
    if (value instanceof DocumentReference) {
        throw new Error('В данных есть ссылка на документ, такой бэкап сохранить нельзя');
    }
    if (isTimestamp(value)) {
        return {
            [TS_MARK]: true,
            seconds: value.seconds,
            nanoseconds: value.nanoseconds,
        };
    }
    if (Array.isArray(value)) return value.map(serializeBackupValue);
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
            out[key] = serializeBackupValue(item);
        });
        return out;
    }
    return value;
};

/** Возвращает Timestamp на место перед записью в Firestore. */
export const reviveBackupValue = (value: unknown): unknown => {
    if (isMarkedTimestamp(value)) {
        return new Timestamp(value.seconds, value.nanoseconds);
    }
    if (Array.isArray(value)) return value.map(reviveBackupValue);
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        Object.entries(value as Record<string, unknown>).forEach(([key, item]) => {
            out[key] = reviveBackupValue(item);
        });
        return out;
    }
    return value;
};

const asRecord = (value: unknown, label: string): Record<string, unknown> => {
    const serialized = serializeBackupValue(value);
    if (!serialized || typeof serialized !== 'object' || Array.isArray(serialized)) {
        throw new Error(`${label}: ожидался объект с полями документа`);
    }
    return serialized as Record<string, unknown>;
};

const collectionSpec = (name: string) =>
    FIRESTORE_COLLECTIONS.find((item) => item.name === name);

const readSubcollections = async (
    name: string,
    id: string,
    subcollections: string[]
): Promise<Record<string, BackupSubDoc[]> | undefined> => {
    if (subcollections.length === 0) return undefined;
    const result: Record<string, BackupSubDoc[]> = {};
    for (const sub of subcollections) {
        const snap = await getDocs(collection(db, name, id, sub));
        result[sub] = snap.docs.map((subDoc) => ({
            id: subDoc.id,
            data: asRecord(subDoc.data(), `${name}/${id}/${sub}/${subDoc.id}`),
        }));
    }
    return result;
};

/** Читает рабочие коллекции. users в файл не попадает. */
export const exportFirestoreBackup = async (): Promise<FirestoreBackup> => {
    const collections: Record<string, BackupDoc[]> = {};

    for (const item of FIRESTORE_COLLECTIONS) {
        const snap = await getDocs(collection(db, item.name));
        const docs: BackupDoc[] = [];
        for (const document of snap.docs) {
            const subcollections = await readSubcollections(
                item.name,
                document.id,
                item.subcollections ?? []
            );
            docs.push({
                id: document.id,
                data: asRecord(document.data(), `${item.name}/${document.id}`),
                ...(subcollections ? { subcollections } : {}),
            });
        }
        collections[item.name] = docs;
    }

    return {
        version: BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        collections,
    };
};

const pad = (value: number) => String(value).padStart(2, '0');

export const backupFilename = (date = new Date()) =>
    `sl-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;

export const downloadFirestoreBackup = (backup: FirestoreBackup, filename = backupFilename()) => {
    const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
};

const requireDoc = (value: unknown, label: string): BackupSubDoc => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${label}: документ должен быть объектом`);
    }
    const rec = value as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) {
        throw new Error(`${label}: у документа нет id`);
    }
    if (!rec.data || typeof rec.data !== 'object' || Array.isArray(rec.data)) {
        throw new Error(`${label}: поле data должно быть объектом`);
    }
    return { id: rec.id, data: rec.data as Record<string, unknown> };
};

/** Проверяет файл и возвращает бэкап. Чужие коллекции и другая версия отклоняются. */
export const parseFirestoreBackup = (raw: string): FirestoreBackup => {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        throw new Error('Файл не является JSON');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('В файле нет объекта бэкапа');
    }
    const root = parsed as Record<string, unknown>;
    if (root.version !== BACKUP_VERSION) {
        throw new Error('Версия файла не поддерживается');
    }
    if (!root.collections || typeof root.collections !== 'object' || Array.isArray(root.collections)) {
        throw new Error('В файле нет коллекций');
    }
    const source = root.collections as Record<string, unknown>;
    const collections: Record<string, BackupDoc[]> = {};

    for (const [name, docs] of Object.entries(source)) {
        const spec = collectionSpec(name);
        if (!spec) {
            throw new Error(`Коллекция «${name}» не входит в бэкап приложения`);
        }
        if (!Array.isArray(docs)) {
            throw new Error(`Коллекция «${name}» должна быть списком документов`);
        }
        const allowedSubs = new Set(spec.subcollections ?? []);
        collections[name] = docs.map((item, index) => {
            const label = `${name}[${index}]`;
            const document = requireDoc(item, label);
            const rawSubs = (item as { subcollections?: unknown }).subcollections;
            if (rawSubs === undefined) return document;
            if (!rawSubs || typeof rawSubs !== 'object' || Array.isArray(rawSubs)) {
                throw new Error(`${label}: subcollections должен быть объектом`);
            }
            const subcollections: Record<string, BackupSubDoc[]> = {};
            for (const [subName, subDocs] of Object.entries(rawSubs as Record<string, unknown>)) {
                if (!allowedSubs.has(subName)) {
                    throw new Error(`${label}: подколлекция «${subName}» не поддерживается`);
                }
                if (!Array.isArray(subDocs)) {
                    throw new Error(`${label}: «${subName}» должна быть списком`);
                }
                subcollections[subName] = subDocs.map((subDoc, subIndex) =>
                    requireDoc(subDoc, `${label}/${subName}[${subIndex}]`)
                );
            }
            return { ...document, subcollections };
        });
    }

    return {
        version: BACKUP_VERSION,
        exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : '',
        collections,
    };
};

export const countBackupDocuments = (backup: FirestoreBackup) => {
    let count = 0;
    Object.values(backup.collections).forEach((docs) => {
        docs.forEach((document) => {
            count += 1;
            Object.values(document.subcollections ?? {}).forEach((subs) => {
                count += subs.length;
            });
        });
    });
    return count;
};

const commitSets = async (
    ops: { ref: DocumentReference; data: Record<string, unknown> }[]
) => {
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        ops.slice(i, i + BATCH_LIMIT).forEach((op) => batch.set(op.ref, op.data));
        await batch.commit();
    }
};

/**
 * Заменяет коллекции из файла их содержимым.
 * Сначала удаляет текущие документы, затем записывает документы бэкапа с исходными id.
 */
export const restoreFirestoreBackup = async (
    backup: FirestoreBackup,
    onProgress?: (progress: BackupProgress) => void
): Promise<number> => {
    const items = Object.keys(backup.collections).map((name) => {
        const spec = collectionSpec(name);
        if (!spec) {
            throw new Error(`Коллекция «${name}» не входит в бэкап приложения`);
        }
        return spec;
    });

    await clearListedCollections(items, (progress) => {
        onProgress?.({
            collection: progress.collection,
            phase: 'delete',
            count: progress.deleted,
        });
    });

    let written = 0;
    for (const [name, docs] of Object.entries(backup.collections)) {
        const ops: { ref: DocumentReference; data: Record<string, unknown> }[] = [];
        docs.forEach((document) => {
            ops.push({
                ref: doc(db, name, document.id),
                data: reviveBackupValue(document.data) as Record<string, unknown>,
            });
            Object.entries(document.subcollections ?? {}).forEach(([subName, subDocs]) => {
                subDocs.forEach((subDoc) => {
                    ops.push({
                        ref: doc(db, name, document.id, subName, subDoc.id),
                        data: reviveBackupValue(subDoc.data) as Record<string, unknown>,
                    });
                });
            });
        });
        if (ops.length > 0) await commitSets(ops);
        written += ops.length;
        onProgress?.({ collection: name, phase: 'write', count: ops.length });
    }

    return written;
};
