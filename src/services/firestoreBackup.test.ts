import { Timestamp } from 'firebase/firestore';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({ db: {} }));

const {
    backupFilename,
    countBackupDocuments,
    parseFirestoreBackup,
    reviveBackupValue,
    serializeBackupValue,
} = await import('./firestoreBackup');

describe('firestoreBackup', () => {
    it('сохраняет Timestamp и возвращает его при заливке', () => {
        const original = new Timestamp(1_700_000_000, 125_000);
        const stored = serializeBackupValue({
            date: original,
            lines: [{ at: original }],
        });
        const revived = reviveBackupValue(JSON.parse(JSON.stringify(stored))) as {
            date: Timestamp;
            lines: { at: Timestamp }[];
        };
        expect(revived.date).toBeInstanceOf(Timestamp);
        expect(revived.date.seconds).toBe(original.seconds);
        expect(revived.date.nanoseconds).toBe(original.nanoseconds);
        expect(revived.lines[0].at.nanoseconds).toBe(125_000);
    });

    it('принимает файл известных коллекций и считает вложенные записи', () => {
        const backup = parseFirestoreBackup(
            JSON.stringify({
                version: 1,
                exportedAt: '2026-11-29T10:00:00.000Z',
                collections: {
                    Printers: [{ id: 'p1', data: { name: 'A' } }],
                    MaintenanceTickets: [
                        {
                            id: 't1',
                            data: { machine: 'A' },
                            subcollections: {
                                entries: [{ id: 'e1', data: { note: 'ok' } }],
                            },
                        },
                    ],
                },
            })
        );
        expect(countBackupDocuments(backup)).toBe(3);
    });

    it('отклоняет чужую коллекцию, подколлекцию и битый файл', () => {
        expect(() => parseFirestoreBackup('{')).toThrow(/JSON/);
        expect(() =>
            parseFirestoreBackup(JSON.stringify({ version: 2, collections: {} }))
        ).toThrow(/Версия/);
        expect(() =>
            parseFirestoreBackup(
                JSON.stringify({
                    version: 1,
                    collections: { users: [] },
                })
            )
        ).toThrow(/users/);
        expect(() =>
            parseFirestoreBackup(
                JSON.stringify({
                    version: 1,
                    collections: {
                        Printers: [
                            {
                                id: 'p1',
                                data: {},
                                subcollections: { secret: [] },
                            },
                        ],
                    },
                })
            )
        ).toThrow(/secret/);
    });

    it('даёт имя файла с датой и временем', () => {
        expect(backupFilename(new Date(2026, 10, 29, 13, 9))).toBe(
            'sl-backup-2026-11-29-1309.json'
        );
    });
});
