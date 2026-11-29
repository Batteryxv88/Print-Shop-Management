import { useRef, useState, type ChangeEvent } from 'react';
import {
    CLEAR_CONFIRM_PHRASE,
    FIRESTORE_COLLECTIONS,
    clearAllFirestoreCollections,
    type ClearProgress,
} from '../../../services/clearFirestore';
import {
    RESTORE_CONFIRM_PHRASE,
    countBackupDocuments,
    downloadFirestoreBackup,
    exportFirestoreBackup,
    parseFirestoreBackup,
    restoreFirestoreBackup,
    type BackupProgress,
    type FirestoreBackup,
} from '../../../services/firestoreBackup';
import cls from './ClearDatabase.module.scss';

type DialogMode = 'clear' | 'restore';

const ClearDatabase = () => {
    const fileRef = useRef<HTMLInputElement>(null);
    const [dialog, setDialog] = useState<DialogMode | null>(null);
    const [phrase, setPhrase] = useState('');
    const [acknowledged, setAcknowledged] = useState(false);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState('');
    const [status, setStatus] = useState('');
    const [clearProgress, setClearProgress] = useState<ClearProgress | null>(null);
    const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(null);
    const [pendingBackup, setPendingBackup] = useState<FirestoreBackup | null>(null);

    const confirmPhrase =
        dialog === 'restore' ? RESTORE_CONFIRM_PHRASE : CLEAR_CONFIRM_PHRASE;
    const phraseMatches = phrase.trim() === confirmPhrase;
    const canConfirm = phraseMatches && acknowledged && !running;

    const close = () => {
        if (running) return;
        setDialog(null);
        setPhrase('');
        setAcknowledged(false);
        setError('');
        setPendingBackup(null);
    };

    const openClear = () => {
        setPhrase('');
        setAcknowledged(false);
        setError('');
        setStatus('');
        setClearProgress(null);
        setPendingBackup(null);
        setDialog('clear');
    };

    const runClear = async () => {
        if (dialog !== 'clear' || !canConfirm) return;
        setRunning(true);
        setError('');
        setStatus('');
        try {
            const results = await clearAllFirestoreCollections((next) => {
                setClearProgress(next);
            });
            const deletedTotal = results.reduce((sum, item) => sum + item.deleted, 0);
            setStatus(
                `Готово. Удалено документов: ${deletedTotal}. Обновите страницу, чтобы списки в интерфейсе стали пустыми.`
            );
            setDialog(null);
            setPhrase('');
            setAcknowledged(false);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось очистить базу');
        } finally {
            setRunning(false);
            setClearProgress(null);
        }
    };

    const downloadBackup = async () => {
        setRunning(true);
        setError('');
        setStatus('');
        try {
            const backup = await exportFirestoreBackup();
            downloadFirestoreBackup(backup);
            setStatus(`Бэкап скачан. Документов: ${countBackupDocuments(backup)}.`);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось скачать бэкап');
        } finally {
            setRunning(false);
        }
    };

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;
        setError('');
        setStatus('');
        try {
            const backup = parseFirestoreBackup(await file.text());
            setPhrase('');
            setAcknowledged(false);
            setPendingBackup(backup);
            setDialog('restore');
        } catch (err) {
            setPendingBackup(null);
            setError(err instanceof Error ? err.message : 'Файл бэкапа не подошёл');
        }
    };

    const runRestore = async () => {
        if (dialog !== 'restore' || !pendingBackup || !canConfirm) return;
        setRunning(true);
        setError('');
        setStatus('');
        try {
            const written = await restoreFirestoreBackup(pendingBackup, (next) => {
                setBackupProgress(next);
            });
            setStatus(
                `Готово. Записано документов: ${written}. Обновите страницу, чтобы списки подтянули данные из файла.`
            );
            setDialog(null);
            setPhrase('');
            setAcknowledged(false);
            setPendingBackup(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Не удалось восстановить бэкап');
        } finally {
            setRunning(false);
            setBackupProgress(null);
        }
    };

    const progressText = () => {
        if (clearProgress) {
            return `Удаляю ${clearProgress.collection}: ${clearProgress.deleted}`;
        }
        if (backupProgress) {
            const verb = backupProgress.phase === 'delete' ? 'Удаляю текущие' : 'Записываю';
            return `${verb} ${backupProgress.collection}: ${backupProgress.count}`;
        }
        return '';
    };

    return (
        <div className={cls.panel}>
            <h2 className={cls.title}>Данные</h2>
            <p className={cls.text}>
                Бэкап скачивается JSON-файлом на компьютер. Заливка возвращает
                эти коллекции к состоянию файла. Очистка удаляет их без файла.
                Коллекция users и учётные записи Firebase Auth не затрагиваются.
            </p>
            <ul className={cls.list}>
                {FIRESTORE_COLLECTIONS.map((item) => (
                    <li key={item.name}>{item.name}</li>
                ))}
            </ul>
            <div className={cls.buttons}>
                <button
                    type="button"
                    className={cls.button}
                    disabled={running}
                    onClick={downloadBackup}
                >
                    {running && !dialog ? 'Скачивание…' : 'Скачать бэкап'}
                </button>
                <button
                    type="button"
                    className={cls.button}
                    disabled={running}
                    onClick={() => fileRef.current?.click()}
                >
                    Залить бэкап
                </button>
                <button
                    type="button"
                    className={cls.dangerButton}
                    disabled={running}
                    onClick={openClear}
                >
                    Очистить все коллекции
                </button>
            </div>
            <input
                ref={fileRef}
                className={cls.file}
                type="file"
                accept="application/json,.json"
                onChange={onFile}
            />

            {status && <p className={cls.result}>{status}</p>}
            {error && !dialog && <p className={cls.error}>{error}</p>}

            {dialog && (
                <div className={cls.overlay} role="presentation" onMouseDown={close}>
                    <div
                        className={cls.dialog}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="data-dialog-title"
                        onMouseDown={(event) => event.stopPropagation()}
                    >
                        <h3 id="data-dialog-title" className={cls.dialogTitle}>
                            {dialog === 'restore' ? 'Залить бэкап?' : 'Удалить данные?'}
                        </h3>
                        <p className={cls.text}>
                            {dialog === 'restore' ? (
                                <>
                                    Пользователи не затрагиваются. Документы
                                    коллекций из файла будут заменены, в том
                                    числе те, что появились после бэкапа. В
                                    файле документов:{' '}
                                    {pendingBackup ? countBackupDocuments(pendingBackup) : 0}.
                                    Чтобы продолжить, отметьте согласие и введите{' '}
                                    <strong>{RESTORE_CONFIRM_PHRASE}</strong>.
                                </>
                            ) : (
                                <>
                                    Пользователи не затрагиваются. Остальные
                                    данные восстановить нельзя, если нет
                                    бэкапа. Чтобы продолжить, отметьте согласие
                                    и введите <strong>{CLEAR_CONFIRM_PHRASE}</strong>.
                                </>
                            )}
                        </p>
                        <label className={cls.check}>
                            <input
                                type="checkbox"
                                checked={acknowledged}
                                disabled={running}
                                onChange={(event) => setAcknowledged(event.target.checked)}
                            />
                            <span>
                                {dialog === 'restore'
                                    ? 'Я понимаю, что текущие данные этих коллекций будут заменены'
                                    : 'Я понимаю, что данные нельзя восстановить'}
                            </span>
                        </label>
                        <label className={cls.field}>
                            <span>Подтверждение</span>
                            <input
                                className={cls.input}
                                value={phrase}
                                disabled={running}
                                autoComplete="off"
                                spellCheck={false}
                                placeholder={confirmPhrase}
                                onChange={(event) => setPhrase(event.target.value)}
                            />
                        </label>
                        {progressText() && <p className={cls.text}>{progressText()}</p>}
                        {error && <p className={cls.error}>{error}</p>}
                        <div className={cls.actions}>
                            <button
                                type="button"
                                className={cls.cancel}
                                disabled={running}
                                onClick={close}
                            >
                                Отмена
                            </button>
                            <button
                                type="button"
                                className={cls.dangerButton}
                                disabled={!canConfirm}
                                onClick={dialog === 'restore' ? runRestore : runClear}
                            >
                                {running
                                    ? dialog === 'restore'
                                        ? 'Заливка…'
                                        : 'Удаление…'
                                    : dialog === 'restore'
                                      ? 'Залить файл'
                                      : 'Удалить навсегда'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ClearDatabase;
