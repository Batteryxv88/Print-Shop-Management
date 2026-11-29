import {
    collection,
    getDocs,
    writeBatch,
    type DocumentReference,
} from 'firebase/firestore';
import { db } from './firebase';

/** Фраза, которую нужно ввести в админке, чтобы запустить очистку. */
export const CLEAR_CONFIRM_PHRASE = 'ОЧИСТИТЬ';

/**
 * Корневые коллекции приложения. Коллекция users не входит: учётные записи сохраняются.
 * Клиентский SDK не умеет перечислять коллекции, поэтому список задан явно.
 * Подколлекции удаляются до родительского документа, иначе записи останутся сиротами.
 */
export const FIRESTORE_COLLECTIONS: {
    name: string;
    subcollections?: string[];
}[] = [
    { name: 'Printers' },
    { name: 'Parts' },
    { name: 'UsedParts' },
    { name: 'Toners' },
    { name: 'TonersStorage' },
    { name: 'Materials' },
    { name: 'materials' },
    { name: 'Laminations' },
    { name: 'KnivesHolders' },
    { name: 'quantityToOrder' },
    { name: 'Forms' },
    { name: 'CounterReadings' },
    { name: 'MaterialUsages' },
    { name: 'InventorySessions' },
    { name: 'StockLots' },
    { name: 'StockMovements' },
    { name: 'AppSettings' },
    { name: 'MaintenanceTickets', subcollections: ['entries'] },
];

const BATCH_LIMIT = 450;

export type ClearProgress = {
    collection: string;
    deleted: number;
};

const commitDeletes = async (refs: DocumentReference[]) => {
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        refs.slice(i, i + BATCH_LIMIT).forEach((ref) => batch.delete(ref));
        await batch.commit();
    }
};

const collectRefs = async (
    name: string,
    subcollections: string[]
): Promise<DocumentReference[]> => {
    const snap = await getDocs(collection(db, name));
    const refs: DocumentReference[] = [];

    for (const document of snap.docs) {
        for (const sub of subcollections) {
            const subSnap = await getDocs(collection(db, name, document.id, sub));
            subSnap.docs.forEach((subDoc) => refs.push(subDoc.ref));
        }
        refs.push(document.ref);
    }

    return refs;
};

/** Удаляет документы указанных коллекций. Пустые коллекции пропускаются. */
export const clearListedCollections = async (
    items: { name: string; subcollections?: string[] }[],
    onProgress?: (progress: ClearProgress) => void
): Promise<ClearProgress[]> => {
    const results: ClearProgress[] = [];

    for (const item of items) {
        const refs = await collectRefs(item.name, item.subcollections ?? []);
        if (refs.length > 0) {
            await commitDeletes(refs);
        }
        const progress = { collection: item.name, deleted: refs.length };
        results.push(progress);
        onProgress?.(progress);
    }

    return results;
};

/** Удаляет все документы рабочих коллекций. Коллекция users не входит в список. */
export const clearAllFirestoreCollections = (
    onProgress?: (progress: ClearProgress) => void
) => clearListedCollections(FIRESTORE_COLLECTIONS, onProgress);
