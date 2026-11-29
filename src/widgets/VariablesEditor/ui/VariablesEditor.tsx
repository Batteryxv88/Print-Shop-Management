import { useEffect, useRef, useState, FormEvent } from 'react';
import cls from './VariablesEditor.module.scss';
import { usePrinters } from '../../../app/providers/StoreProvider/Store/hooks';
import { useAppDispatch, useAppSelector } from '../../../app/providers/StoreProvider/Store/hooks';
import { loadAppSettings } from '../../../app/providers/StoreProvider/Store/AppSettingsSlice';
import { saveCounterReadingDay } from '../../../app/providers/StoreProvider/Store/CounterReadingSlice';
import {
    addPrinter,
    updatePrinter,
    deletePrinter,
    createOptionId,
    parseClickUnit,
    Printer,
    PrinterInput,
    PrinterOption,
} from '../../../services/printers';
import { resolvePrinterColors } from '../../../shared/lib/printers/tonerColors';
import {
    canonicalModel,
    getUniqueModels,
} from '../../../shared/lib/printers/printerUtils';
import ExcelPartsUpload from './ExcelPartsUpload';
import ColorConfigFields from './ColorConfigFields';
import DeleteButton from '../../../shared/ui/DeleteButton/DeleteButton';
import DeleteBinIcon from '../../../shared/assets/icon/delete-bin.svg';

type Section = 'printers' | 'schedule';

type ConfirmState =
    | { type: 'delete-printer'; printer: Printer }
    | { type: 'delete-option'; printer: Printer; optionId: string; model: string }
    | { type: 'replace' }
    | null;

const apparatusWith = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    const word = mod10 === 1 && mod100 !== 11 ? 'аппаратом' : 'аппаратами';
    return `${count} ${word}`;
};

const alreadyOnModel = (count: number): string => {
    const mod10 = count % 10;
    const mod100 = count % 100;
    const word =
        mod10 === 1 && mod100 !== 11
            ? 'аппарат'
            : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
              ? 'аппарата'
              : 'аппаратов';
    return `уже ${count} ${word}`;
};

const emptyForm: PrinterInput = {
    name: '',
    model: '',
    ip: '',
    serialNumber: '',
    options: [],
    colorMode: 'color',
    colors: ['C', 'M', 'Y', 'K'],
};

const VariablesEditor = () => {
    const dispatch = useAppDispatch();
    const { printers, isLoading } = usePrinters();
    const {
        counterReadingDay,
        settingsLoaded,
        saving: scheduleSaving,
        error: scheduleError,
    } = useAppSelector((state) => state.counterReading);

    const [section, setSection] = useState<Section>('printers');
    const [form, setForm] = useState<PrinterInput>(emptyForm);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [highlightId, setHighlightId] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [dayDraft, setDayDraft] = useState('');
    const [daySavedFlash, setDaySavedFlash] = useState(false);
    const [confirm, setConfirm] = useState<ConfirmState>(null);

    const [optionDraft, setOptionDraft] = useState({ model: '', serialNumber: '' });
    const formRef = useRef<HTMLFormElement>(null);
    const formTitleRef = useRef<HTMLHeadingElement>(null);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const scrolledHighlight = useRef<string | null>(null);
    const knownModels = getUniqueModels(printers);
    const resolvedModel = canonicalModel(form.model, knownModels);
    const sharesWarehouse =
        Boolean(resolvedModel) && knownModels.includes(resolvedModel);
    const sharedWith = sharesWarehouse
        ? printers.filter(
              (printer) =>
                  (printer.model || '').trim() === resolvedModel &&
                  printer.id !== editingId
          ).length
        : 0;

    useEffect(() => {
        dispatch(loadAppSettings());
    }, [dispatch]);

    useEffect(() => {
        if (!settingsLoaded) return;
        setDayDraft(
            counterReadingDay != null ? String(counterReadingDay) : ''
        );
    }, [settingsLoaded, counterReadingDay]);

    useEffect(() => {
        if (!highlightId) {
            scrolledHighlight.current = null;
            return;
        }
        if (!printers.some((printer) => printer.id === highlightId)) return;
        if (scrolledHighlight.current !== highlightId) {
            document
                .getElementById(`printer-card-${highlightId}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            scrolledHighlight.current = highlightId;
        }
        const timer = window.setTimeout(() => setHighlightId(null), 4000);
        return () => window.clearTimeout(timer);
    }, [highlightId, printers]);

    const handleSaveCounterDay = async (e: FormEvent) => {
        e.preventDefault();
        setDaySavedFlash(false);
        const trimmed = dayDraft.trim();
        if (!trimmed) {
            await dispatch(saveCounterReadingDay(null));
            setDaySavedFlash(true);
            return;
        }
        const day = Number(trimmed);
        if (!Number.isFinite(day) || day < 1 || day > 31) {
            return;
        }
        const result = await dispatch(saveCounterReadingDay(Math.round(day)));
        if (saveCounterReadingDay.fulfilled.match(result)) {
            setDaySavedFlash(true);
        }
    };

    const validate = (data: PrinterInput): string | null => {
        const name = data.name.trim();
        const model = data.model.trim();

        if (name.length < 3) {
            return 'Имя принтера обязательно и должно быть не меньше 3 символов';
        }
        if (!model) {
            return 'Модель принтера обязательна';
        }
        if (!parseClickUnit(data.clickUnit)) {
            return 'Укажите, в чём считается клик: A4, A3 или метры';
        }

        const duplicate = printers.find(
            (p) =>
                p.name.toLowerCase() === name.toLowerCase() &&
                p.id !== editingId
        );
        if (duplicate) {
            return 'Принтер с таким именем уже существует';
        }

        return null;
    };

    const buildPayload = (): PrinterInput => ({
        name: form.name.trim(),
        model: canonicalModel(form.model, getUniqueModels(printers)),
        ip: form.ip?.trim() || '',
        serialNumber: form.serialNumber?.trim() || '',
        options: form.options || [],
        colorMode: form.colorMode || 'color',
        colors: resolvePrinterColors(form),
        clickUnit: parseClickUnit(form.clickUnit),
    });

    const finishPrinterForm = () => {
        setForm(emptyForm);
        setEditingId(null);
        setConfirm(null);
    };

    const applyExistingModel = (model: string) => {
        const sibling = printers.find(
            (printer) => (printer.model || '').trim() === model
        );
        setForm((prev) => ({
            ...prev,
            model,
            ...(sibling
                ? {
                      colorMode: sibling.colorMode || 'color',
                      colors: resolvePrinterColors(sibling),
                      clickUnit: sibling.clickUnit,
                  }
                : {}),
        }));
        setError('');
        if (!editingId && !form.name.trim()) {
            window.setTimeout(() => nameInputRef.current?.focus(), 0);
        }
    };

    const handleSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError('');
        setNotice('');

        const validationError = validate(form);
        if (validationError) {
            setError(validationError);
            return;
        }

        const payload = buildPayload();
        setSaving(true);
        try {
            if (editingId) {
                await updatePrinter(editingId, payload);
                setNotice(`Изменения «${payload.name}» сохранены`);
                finishPrinterForm();
            } else {
                const id = await addPrinter(payload);
                setNotice(`Принтер «${payload.name}» сохранён`);
                setHighlightId(id);
                finishPrinterForm();
            }
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось сохранить принтер'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleEdit = (printer: Printer) => {
        setEditingId(printer.id);
        setExpandedId((current) => (current === printer.id ? null : current));
        setForm({
            name: printer.name,
            model: printer.model,
            ip: printer.ip || '',
            serialNumber: printer.serialNumber || '',
            options: printer.options ? [...printer.options] : [],
            colorMode: printer.colorMode || 'color',
            colors: resolvePrinterColors(printer),
            clickUnit: printer.clickUnit,
        });
        setOptionDraft({ model: '', serialNumber: '' });
        setConfirm(null);
        setError('');
        setNotice('');
        window.setTimeout(() => {
            formTitleRef.current?.scrollIntoView({
                behavior: 'auto',
                block: 'start',
            });
        }, 0);
    };

    const handleCancelEdit = () => {
        setExpandedId((current) => (current === editingId ? null : current));
        setEditingId(null);
        setForm(emptyForm);
        setOptionDraft({ model: '', serialNumber: '' });
        setConfirm(null);
        setError('');
    };

    const confirmDelete = async () => {
        if (!confirm || confirm.type !== 'delete-printer') return;
        const printer = confirm.printer;
        setSaving(true);
        setError('');
        try {
            await deletePrinter(printer.id);
            if (editingId === printer.id) {
                handleCancelEdit();
            }
            if (expandedId === printer.id) {
                setExpandedId(null);
            }
            setConfirm(null);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось удалить принтер'
            );
        } finally {
            setSaving(false);
        }
    };

    const confirmReplace = async () => {
        if (!editingId) return;
        const validationError = validate(form);
        if (validationError) {
            setError(validationError);
            setConfirm(null);
            return;
        }

        const payload = buildPayload();
        const previousId = editingId;
        setSaving(true);
        setError('');
        try {
            const id = await addPrinter(payload);
            await deletePrinter(previousId);
            setNotice(`Принтер «${payload.name}» заведён как новый`);
            setHighlightId(id);
            if (expandedId === previousId) {
                setExpandedId(null);
            }
            finishPrinterForm();
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось завести новый аппарат'
            );
        } finally {
            setSaving(false);
        }
    };

    const persistPrinter = async (
        printer: Printer,
        patch: Partial<PrinterInput>
    ) => {
        await updatePrinter(printer.id, {
            name: printer.name,
            model: printer.model,
            ip: printer.ip || '',
            serialNumber: printer.serialNumber || '',
            options: printer.options || [],
            colorMode: printer.colorMode || 'color',
            colors: resolvePrinterColors(printer),
            clickUnit: printer.clickUnit,
            ...patch,
        });
    };

    const handleAddOption = async (printer: Printer) => {
        const model = optionDraft.model.trim();
        if (model.length < 2) {
            setError('Модель опции обязательна (минимум 2 символа)');
            return;
        }

        const newOption: PrinterOption = {
            id: createOptionId(),
            model,
            serialNumber: optionDraft.serialNumber.trim(),
        };

        const options = [...(printer.options || []), newOption];
        try {
            await persistPrinter(printer, { options });
            setOptionDraft({ model: '', serialNumber: '' });
            setError('');
            if (editingId === printer.id) {
                setForm((prev) => ({ ...prev, options }));
            }
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось добавить опцию'
            );
        }
    };

    const handleUpdateOption = async (
        printer: Printer,
        optionId: string,
        patch: Partial<PrinterOption>
    ) => {
        const options = (printer.options || []).map((opt) =>
            opt.id === optionId ? { ...opt, ...patch } : opt
        );
        try {
            await persistPrinter(printer, { options });
            if (editingId === printer.id) {
                setForm((prev) => ({ ...prev, options }));
            }
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось обновить опцию'
            );
        }
    };

    const confirmDeleteOption = async () => {
        if (!confirm || confirm.type !== 'delete-option') return;
        const { printer, optionId } = confirm;
        const options = (printer.options || []).filter((o) => o.id !== optionId);
        setSaving(true);
        try {
            await persistPrinter(printer, { options });
            if (editingId === printer.id) {
                setForm((prev) => ({ ...prev, options }));
            }
            setConfirm(null);
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : 'Не удалось удалить опцию'
            );
        } finally {
            setSaving(false);
        }
    };

    const runConfirm = () => {
        if (!confirm) return;
        if (confirm.type === 'delete-printer') {
            void confirmDelete();
            return;
        }
        if (confirm.type === 'delete-option') {
            void confirmDeleteOption();
            return;
        }
        void confirmReplace();
    };

    const editingName = form.name.trim() || 'принтер';

    return (
        <div className={cls.editor}>
            <div className={cls.topBar}>
            <div className={cls.sections}>
                <button
                    type="button"
                    className={
                        section === 'printers'
                            ? cls.sectionActive
                            : cls.sectionButton
                    }
                    onClick={() => setSection('printers')}
                >
                    Принтеры
                </button>
                <button
                    type="button"
                    className={
                        section === 'schedule'
                            ? cls.sectionActive
                            : cls.sectionButton
                    }
                    onClick={() => setSection('schedule')}
                >
                    Расписание
                </button>
            </div>
            </div>

            {section === 'schedule' && (
                <div className={cls.content}>
                    <p className={cls.hint}>
                        Дата снятия счётчиков — число месяца, в которое нужно
                        снимать показания. В этот день программа напомнит; если
                        не отметить снятие, напоминание останется до выполнения.
                    </p>

                    <form
                        className={`${cls.form} ${cls.scheduleForm}`}
                        onSubmit={handleSaveCounterDay}
                    >
                        <div className={cls.scheduleRow}>
                            <label className={cls.scheduleLabel} htmlFor="counterReadingDay">
                                Дата снятия счетчиков
                            </label>
                            <input
                                id="counterReadingDay"
                                className={`${cls.input} ${cls.dayInput}`}
                                type="number"
                                min={1}
                                max={31}
                                value={dayDraft}
                                onChange={(e) => {
                                    setDayDraft(e.target.value);
                                    setDaySavedFlash(false);
                                }}
                                placeholder="15"
                            />
                            <button
                                type="submit"
                                className={cls.submit}
                                disabled={scheduleSaving}
                            >
                                {scheduleSaving ? '...' : 'Сохранить'}
                            </button>
                            {daySavedFlash && !scheduleError && (
                                <span className={cls.success}>Сохранено</span>
                            )}
                        </div>
                        <p className={cls.fieldHint}>
                            День месяца (1–31). В короткие месяцы — последний день.
                            Пусто = напоминания выкл.
                        </p>
                        {scheduleError && (
                            <p className={cls.error}>{scheduleError}</p>
                        )}
                    </form>
                </div>
            )}

            {section === 'printers' && (
                <div className={`${cls.content} ${cls.work}`}>
                    <form
                        ref={formRef}
                        className={cls.form}
                        onSubmit={handleSubmit}
                    >
                        <h3 ref={formTitleRef} className={cls.formTitle}>
                            {editingId
                                ? `Редактирование: ${editingName}`
                                : 'Новый принтер'}
                        </h3>
                        {knownModels.length > 0 && (
                            <div className={cls.modelPicks}>
                                {knownModels.map((model) => {
                                    const count = printers.filter(
                                        (printer) =>
                                            (printer.model || '').trim() ===
                                            model
                                    ).length;
                                    const active = resolvedModel === model;
                                    return (
                                        <button
                                            key={model}
                                            type="button"
                                            className={`${cls.modelPick} ${
                                                active ? cls.modelPickActive : ''
                                            }`}
                                            onClick={() =>
                                                applyExistingModel(model)
                                            }
                                        >
                                            Ещё один · {model}
                                            <span className={cls.modelPickCount}>
                                                {alreadyOnModel(count)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                        <div className={cls.formRow}>
                            <label className={cls.label}>
                                Имя *
                                <input
                                    ref={nameInputRef}
                                    className={cls.input}
                                    value={form.name}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            name: e.target.value,
                                        }))
                                    }
                                    placeholder="например C71cf"
                                    minLength={3}
                                    required
                                />
                            </label>
                            <label className={cls.label}>
                                Модель *
                                <input
                                    className={cls.input}
                                    value={form.model}
                                    list="printer-model-options"
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            model: e.target.value,
                                        }))
                                    }
                                    placeholder="например AccurioPress C3070"
                                    required
                                />
                                <datalist id="printer-model-options">
                                    {knownModels.map((model) => (
                                        <option key={model} value={model} />
                                    ))}
                                </datalist>
                                {form.model.trim() ? (
                                    <p className={cls.fieldHint}>
                                        {sharesWarehouse && sharedWith > 0
                                            ? `Склад общий с ${apparatusWith(sharedWith)}. Замены и FIFO останутся на этом имени.`
                                            : sharesWarehouse
                                              ? 'Склад этой модели уже есть. Замены и FIFO останутся на этом имени.'
                                              : 'Будет новый склад этой модели.'}
                                    </p>
                                ) : null}
                            </label>
                            <label className={cls.label}>
                                Серийный номер
                                <input
                                    className={cls.input}
                                    value={form.serialNumber || ''}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            serialNumber: e.target.value,
                                        }))
                                    }
                                    placeholder="S/N тушки"
                                />
                            </label>
                            <label className={cls.label}>
                                IP
                                <input
                                    className={cls.input}
                                    value={form.ip}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            ip: e.target.value,
                                        }))
                                    }
                                    placeholder="192.168.0.10"
                                />
                            </label>
                            <label className={cls.label}>
                                Клик считается в *
                                <select
                                    className={cls.input}
                                    value={form.clickUnit || ''}
                                    onChange={(e) =>
                                        setForm((prev) => ({
                                            ...prev,
                                            clickUnit: parseClickUnit(
                                                e.target.value
                                            ),
                                        }))
                                    }
                                    required
                                >
                                    <option value="">не указано</option>
                                    <option value="a4">A4</option>
                                    <option value="a3">A3</option>
                                    <option value="meter">метры</option>
                                </select>
                            </label>
                        </div>

                        <ColorConfigFields
                            colorMode={form.colorMode || 'color'}
                            colors={form.colors || ['C', 'M', 'Y', 'K']}
                            onChange={({ colorMode, colors }) =>
                                setForm((prev) => ({
                                    ...prev,
                                    colorMode,
                                    colors,
                                }))
                            }
                        />

                        {error && <p className={cls.error}>{error}</p>}
                        {notice && <p className={cls.success}>{notice}</p>}

                        <div className={cls.formActions}>
                            <button
                                type="submit"
                                className={cls.submit}
                                disabled={saving}
                            >
                                {editingId
                                    ? saving
                                        ? 'Сохранение...'
                                        : 'Сохранить'
                                    : saving
                                      ? 'Добавление...'
                                      : 'Добавить принтер'}
                            </button>
                            {editingId && (
                                <button
                                    type="button"
                                    className={cls.cancel}
                                    onClick={handleCancelEdit}
                                >
                                    Отмена
                                </button>
                            )}
                            {editingId && (
                                <button
                                    type="button"
                                    className={cls.replaceBtn}
                                    disabled={saving}
                                    onClick={() => {
                                        const validationError = validate(form);
                                        if (validationError) {
                                            setError(validationError);
                                            return;
                                        }
                                        setError('');
                                        setConfirm({ type: 'replace' });
                                    }}
                                >
                                    Завести как новый аппарат
                                </button>
                            )}
                        </div>
                    </form>

                    <div className={cls.tableWrapper}>
                        {isLoading && printers.length === 0 ? (
                            <p className={cls.empty}>Загрузка...</p>
                        ) : printers.length === 0 ? (
                            <p className={cls.empty}>Принтеры не найдены</p>
                        ) : (
                            <div className={cls.printerList}>
                                <div className={cls.listHead}>
                                    <span>Имя</span>
                                    <span>Модель</span>
                                    <span>S/N</span>
                                    <span>IP</span>
                                    <span>Тонеры</span>
                                    <span />
                                </div>
                                {printers.map((printer) => {
                                    const expanded = expandedId === printer.id;
                                    const highlighted = highlightId === printer.id;
                                    return (
                                        <div
                                            key={printer.id}
                                            id={`printer-card-${printer.id}`}
                                            className={`${cls.printerCard} ${
                                                highlighted ? cls.printerCardHighlight : ''
                                            }`}
                                        >
                                            <div className={cls.printerHeader}>
                                                <strong className={cls.printerName}>
                                                    {printer.name}
                                                </strong>
                                                <span className={cls.cell}>{printer.model}</span>
                                                <span className={cls.cell}>
                                                    {printer.serialNumber || '—'}
                                                </span>
                                                <span className={cls.cell}>
                                                    {printer.ip || '—'}
                                                </span>
                                                <span className={cls.cell}>
                                                    {resolvePrinterColors(printer).join(' ')}
                                                    {(printer.options || []).length
                                                        ? ` · ${(printer.options || []).length}`
                                                        : ''}
                                                </span>
                                                <div className={cls.actions}>
                                                    <button
                                                        type="button"
                                                        className={cls.editBtn}
                                                        onClick={() =>
                                                            setExpandedId(
                                                                expanded
                                                                    ? null
                                                                    : printer.id
                                                            )
                                                        }
                                                    >
                                                        {expanded ? 'Свернуть' : 'Опции'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={cls.editBtn}
                                                        onClick={() =>
                                                            handleEdit(printer)
                                                        }
                                                    >
                                                        Изменить
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={cls.deleteLabeled}
                                                        aria-label={`Удалить принтер «${printer.name}»`}
                                                        onClick={() =>
                                                            setConfirm({
                                                                type: 'delete-printer',
                                                                printer,
                                                            })
                                                        }
                                                    >
                                                        <DeleteBinIcon
                                                            className={cls.deleteIcon}
                                                        />
                                                        Удалить
                                                    </button>
                                                </div>
                                            </div>

                                            {expanded && (
                                                <div className={cls.printerBody}>
                                                    <div className={cls.subBlock}>
                                                        <h4 className={cls.subTitle}>
                                                            Ресурсные детали ·{' '}
                                                            {printer.model}
                                                        </h4>
                                                        <ExcelPartsUpload
                                                            printerModel={printer.model}
                                                            source="body"
                                                            label="Excel ресурсных деталей тушки"
                                                        />
                                                    </div>

                                                    <div className={cls.subBlock}>
                                                        <h4 className={cls.subTitle}>
                                                            Опции
                                                        </h4>
                                                        <div className={cls.optionForm}>
                                                            <input
                                                                className={cls.input}
                                                                value={optionDraft.model}
                                                                onChange={(e) =>
                                                                    setOptionDraft(
                                                                        (prev) => ({
                                                                            ...prev,
                                                                            model: e.target
                                                                                .value,
                                                                        })
                                                                    )
                                                                }
                                                                placeholder="Модель опции (LU-202, FS-532…)"
                                                            />
                                                            <input
                                                                className={cls.input}
                                                                value={
                                                                    optionDraft.serialNumber
                                                                }
                                                                onChange={(e) =>
                                                                    setOptionDraft(
                                                                        (prev) => ({
                                                                            ...prev,
                                                                            serialNumber:
                                                                                e.target
                                                                                    .value,
                                                                        })
                                                                    )
                                                                }
                                                                placeholder="S/N опции"
                                                            />
                                                            <button
                                                                type="button"
                                                                className={cls.submit}
                                                                onClick={() =>
                                                                    handleAddOption(
                                                                        printer
                                                                    )
                                                                }
                                                            >
                                                                Добавить опцию
                                                            </button>
                                                        </div>

                                                        {(printer.options || [])
                                                            .length === 0 ? (
                                                            <p className={cls.empty}>
                                                                Опций пока нет
                                                            </p>
                                                        ) : (
                                                            (printer.options || []).map(
                                                                (opt) => (
                                                                    <div
                                                                        key={opt.id}
                                                                        className={
                                                                            cls.optionCard
                                                                        }
                                                                    >
                                                                        <div
                                                                            className={
                                                                                cls.optionRow
                                                                            }
                                                                        >
                                                                            <label
                                                                                className={
                                                                                    cls.label
                                                                                }
                                                                            >
                                                                                Модель
                                                                                <input
                                                                                    className={
                                                                                        cls.input
                                                                                    }
                                                                                    defaultValue={
                                                                                        opt.model
                                                                                    }
                                                                                    key={`m-${opt.id}-${opt.model}`}
                                                                                    onBlur={(
                                                                                        e
                                                                                    ) =>
                                                                                        handleUpdateOption(
                                                                                            printer,
                                                                                            opt.id,
                                                                                            {
                                                                                                model: e
                                                                                                    .target
                                                                                                    .value.trim(),
                                                                                            }
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </label>
                                                                            <label
                                                                                className={
                                                                                    cls.label
                                                                                }
                                                                            >
                                                                                Серийный номер
                                                                                <input
                                                                                    className={
                                                                                        cls.input
                                                                                    }
                                                                                    defaultValue={
                                                                                        opt.serialNumber ||
                                                                                        ''
                                                                                    }
                                                                                    key={`s-${opt.id}-${opt.serialNumber}`}
                                                                                    onBlur={(
                                                                                        e
                                                                                    ) =>
                                                                                        handleUpdateOption(
                                                                                            printer,
                                                                                            opt.id,
                                                                                            {
                                                                                                serialNumber:
                                                                                                    e.target.value.trim(),
                                                                                            }
                                                                                        )
                                                                                    }
                                                                                />
                                                                            </label>
                                                                            <DeleteButton
                                                                                label={`Удалить опцию «${opt.model || ''}»`}
                                                                                onClick={() =>
                                                                                    setConfirm({
                                                                                        type: 'delete-option',
                                                                                        printer,
                                                                                        optionId:
                                                                                            opt.id,
                                                                                        model:
                                                                                            opt.model ||
                                                                                            '',
                                                                                    })
                                                                                }
                                                                            />
                                                                        </div>
                                                                        <ExcelPartsUpload
                                                                            printerModel={
                                                                                printer.model
                                                                            }
                                                                            source="option"
                                                                            optionModel={
                                                                                opt.model
                                                                            }
                                                                            label={`Excel деталей опции ${opt.model}`}
                                                                        />
                                                                    </div>
                                                                )
                                                            )
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {confirm ? (
                <div className={cls.modalOverlay} role="dialog" aria-modal>
                    <div className={cls.modalCard}>
                        <h3 className={cls.modalTitle}>
                            {confirm.type === 'replace'
                                ? 'Новый аппарат'
                                : confirm.type === 'delete-option'
                                  ? 'Удалить опцию'
                                  : 'Удалить принтер'}
                        </h3>
                        <p className={cls.modalText}>
                            {confirm.type === 'replace'
                                ? `«${editingName}» появится как новый принтер. Текущий пропадёт из списков. Старые записи останутся.`
                                : confirm.type === 'delete-option'
                                  ? `Удалить опцию «${confirm.model}» у «${confirm.printer.name}»? Каталог деталей на складе останется.`
                                  : `Удалить «${confirm.printer.name}»? В списках его больше не будет. Старые записи останутся.`}
                        </p>
                        <div className={cls.modalActions}>
                            <button
                                type="button"
                                className={
                                    confirm.type === 'replace'
                                        ? cls.modalPrimary
                                        : cls.modalDanger
                                }
                                disabled={saving}
                                onClick={runConfirm}
                            >
                                {confirm.type === 'replace'
                                    ? 'Завести новый'
                                    : 'Удалить'}
                            </button>
                            <button
                                type="button"
                                className={cls.modalGhost}
                                disabled={saving}
                                onClick={() => setConfirm(null)}
                            >
                                Отмена
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
};

export default VariablesEditor;
