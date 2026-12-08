import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calculator,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Eye,
  LayoutGrid,
  Link2,
  Lock,
  Monitor,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { recordAuditLog } from '../../lib/audit';
import {
  db,
  handleFirestoreError,
  isQuotaExceededError,
  OperationType,
} from '../../lib/firebase';
import {
  BUILT_IN_FIELD_ORDER,
  calculateApplicantScore,
  cloneFormConfig,
  cloneScoringConfig,
  computeMaxPossibleScore,
  DEFAULT_REGISTRATION_FORM_CONFIG,
  DEFAULT_SCORING_CONFIG,
  FORM_THEME_PRESETS,
  formatScoreBn,
} from '../../lib/formConfig';
import { generateDocId, toBnDigits } from '../../lib/utils';
import {
  COMMITMENT_QUESTIONS,
  DEVICE_OPTIONS,
  EXPERIENCE_OPTIONS,
  QUALIFICATION_OPTIONS,
  SKILL_QUESTIONS,
  TYPING_SPEED_OPTIONS,
  type Applicant,
  type BuiltInFieldKey,
  type CustomFieldDef,
  type CustomFieldType,
  type FormSectionId,
  type FormThemePreset,
  type RegistrationFormConfig,
  type RegistrationFormRecord,
  type RegistrationScoringConfig,
  type TriSkillOption,
  type YesNoOption,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';
import { StudentRegistrationForm } from '../StudentRegistrationForm';
import {
  buildBlankFormConfig,
  RegistrationFormsGallery,
  type NewFormTemplate,
} from './RegistrationFormsGallery';

interface RegistrationFormBuilderPanelProps {
  applicants?: Applicant[];
}

type BuilderSubTab = 'fields' | 'design' | 'scoring' | 'preview';

const CUSTOM_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'এক লাইনের লেখা (Text)',
  textarea: 'বড় লেখা (Textarea)',
  number: 'সংখ্যা (Number)',
  date: 'তারিখ (Date)',
  select: 'ড্রপডাউন তালিকা (Select)',
  radio: 'রেডিও বাটন (Radio)',
  yes_no: 'হ্যাঁ / না (Yes/No)',
};

const EMPTY_CUSTOM_DRAFT: {
  id: string | null;
  section: FormSectionId;
  label: string;
  placeholder: string;
  helpText: string;
  type: CustomFieldType;
  optionsText: string;
  required: boolean;
  colSpan: 1 | 2;
} = {
  id: null,
  section: 'additional',
  label: '',
  placeholder: '',
  helpText: '',
  type: 'text',
  optionsText: '',
  required: true,
  colSpan: 1,
};

export function RegistrationFormBuilderPanel({
  applicants = [],
}: RegistrationFormBuilderPanelProps) {
  const {
    user,
    formConfig,
    scoringConfig,
    registrationForms,
    formScoringsById,
    refreshFormConfig,
    refreshScoringConfig,
    refreshRegistrationForms,
    notify,
    setQuotaExceeded,
  } = useApp();

  // Virtual default record when Firestore registrationForms collection is empty
  const managedForms = useMemo<RegistrationFormRecord[]>(() => {
    if (registrationForms.length > 0) return registrationForms;
    return [
      {
        id: 'default',
        title: formConfig.design.formTitle || 'মূল নিবন্ধন ফরম (ডিফল্ট)',
        description:
          formConfig.design.formSubtitle ||
          'ফ্রিল্যান্সিং প্রশিক্ষণার্থী প্রাথমিক নিবন্ধন ফরম',
        isActive: true,
        isDefault: true,
        acceptingResponses: true,
        version: formConfig.version || 1,
        config: formConfig,
        updatedBy: '',
      },
    ];
  }, [registrationForms, formConfig]);

  const [viewMode, setViewMode] = useState<'gallery' | 'editor'>('gallery');
  const [selectedFormId, setSelectedFormId] = useState<string>('default');
  const [draftMetaTitle, setDraftMetaTitle] = useState<string>(
    formConfig.design.formTitle || 'মূল নিবন্ধন ফরম'
  );
  const [draftMetaDesc, setDraftMetaDesc] = useState<string>('');
  const [draftAccepting, setDraftAccepting] = useState<boolean>(true);
  const [galleryBusy, setGalleryBusy] = useState(false);

  const activeFormRecord = useMemo(
    () =>
      managedForms.find((f) => f.id === selectedFormId) ||
      managedForms.find((f) => f.isDefault) ||
      managedForms[0],
    [managedForms, selectedFormId]
  );

  const [subTab, setSubTab] = useState<BuilderSubTab>('fields');
  const [draftForm, setDraftForm] = useState<RegistrationFormConfig>(() =>
    cloneFormConfig(formConfig)
  );
  const [draftScoring, setDraftScoring] = useState<RegistrationScoringConfig>(() =>
    cloneScoringConfig(scoringConfig)
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [expandedSections, setExpandedSections] = useState<Record<FormSectionId, boolean>>({
    personal: true,
    education: true,
    skills: true,
    commitment: true,
    additional: true,
  });

  // Custom field modal state
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState(EMPTY_CUSTOM_DRAFT);

  // Preview viewport switcher
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');

  // Simulator state inside Scoring tab
  const [simEdu, setSimEdu] = useState<string[]>(['Honours / স্নাতক']);
  const [simDevice, setSimDevice] = useState<string>('Laptop আছে');
  const [simExp, setSimExp] = useState<string>('ভালো');
  const [simRegUse, setSimRegUse] = useState<YesNoOption>('হ্যাঁ');
  const [simBnTyping, setSimBnTyping] = useState<YesNoOption>('হ্যাঁ');
  const [simEnTyping, setSimEnTyping] = useState<YesNoOption>('হ্যাঁ');
  const [simSpeed, setSimSpeed] = useState<string>('২০–৩০ WPM');

  useEffect(() => {
    if (!dirty && activeFormRecord) {
      setDraftForm(cloneFormConfig(activeFormRecord.config));
      const sc =
        formScoringsById[activeFormRecord.id] ||
        (activeFormRecord.isDefault ? scoringConfig : DEFAULT_SCORING_CONFIG);
      setDraftScoring(cloneScoringConfig(sc));
      setDraftMetaTitle(activeFormRecord.title);
      setDraftMetaDesc(activeFormRecord.description || '');
      setDraftAccepting(activeFormRecord.acceptingResponses !== false);
    }
  }, [activeFormRecord, formScoringsById, scoringConfig, dirty]);

  const openFormInEditor = (rec: RegistrationFormRecord) => {
    setSelectedFormId(rec.id);
    setDraftForm(cloneFormConfig(rec.config));
    const sc =
      formScoringsById[rec.id] ||
      (rec.isDefault ? scoringConfig : DEFAULT_SCORING_CONFIG);
    setDraftScoring(cloneScoringConfig(sc));
    setDraftMetaTitle(rec.title);
    setDraftMetaDesc(rec.description || '');
    setDraftAccepting(rec.acceptingResponses !== false);
    setDirty(false);
    setSubTab('fields');
    setViewMode('editor');
  };

  const buildShareLink = (formId: string) => {
    if (typeof window === 'undefined') return `#/?form=${formId}`;
    return `${window.location.origin}${window.location.pathname}#/?form=${encodeURIComponent(formId)}`;
  };

  const handleCopyFormLink = (rec: RegistrationFormRecord) => {
    const url = buildShareLink(rec.id);
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(url)
        .then(() => {
          notify(`"${rec.title}" ফরমের ডাইরেক্ট লিংক কপি হয়েছে।`, 'success');
        })
        .catch(() => {
          notify(`লিংক: ${url}`, 'info');
        });
    } else {
      notify(`লিংক: ${url}`, 'info');
    }
  };

  const handleCreateNewForm = async (params: {
    title: string;
    description: string;
    template: NewFormTemplate;
    themePreset: FormThemePreset;
    setAsDefault: boolean;
  }) => {
    if (!user) return;
    setGalleryBusy(true);
    try {
      const actor = (user.email || user.uid).slice(0, 160);
      const newId = generateDocId('FRM').slice(0, 48);
      const batch = writeBatch(db);

      // Materialize existing default form if collection was previously empty
      if (registrationForms.length === 0) {
        const legacyCfgJson = JSON.stringify(formConfig);
        const legacyScoreJson = JSON.stringify(scoringConfig);
        batch.set(doc(db, 'registrationForms', 'default'), {
          id: 'default',
          title: (formConfig.design.formTitle || 'মূল নিবন্ধন ফরম').slice(0, 180),
          description: (formConfig.design.formSubtitle || '').slice(0, 500),
          isActive: true,
          isDefault: !params.setAsDefault,
          acceptingResponses: true,
          version: formConfig.version || 1,
          configJson: legacyCfgJson,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
        batch.set(doc(db, 'registrationFormScoring', 'default'), {
          formId: 'default',
          version: scoringConfig.version || 1,
          configJson: legacyScoreJson,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      } else if (params.setAsDefault) {
        registrationForms.forEach((f) => {
          if (f.isDefault) {
            batch.set(doc(db, 'registrationForms', f.id), {
              id: f.id,
              title: f.title.slice(0, 180),
              description: (f.description || '').slice(0, 500),
              isActive: f.isActive,
              isDefault: false,
              acceptingResponses: f.acceptingResponses,
              version: f.version || 1,
              configJson: JSON.stringify(f.config),
              createdAt: f.createdAt || serverTimestamp(),
              updatedAt: serverTimestamp(),
              updatedBy: actor,
            });
          }
        });
      }

      let createdConfig: RegistrationFormConfig;
      let createdScoring: RegistrationScoringConfig;

      if (params.template === 'blank') {
        createdConfig = buildBlankFormConfig(
          params.title,
          params.description,
          params.themePreset
        );
        createdScoring = cloneScoringConfig(DEFAULT_SCORING_CONFIG);
        createdScoring.enabled = false;
      } else if (params.template === 'clone_default') {
        createdConfig = cloneFormConfig(formConfig);
        createdConfig.design.formTitle = params.title;
        if (params.description) createdConfig.design.formSubtitle = params.description;
        createdConfig.design.themePreset = params.themePreset;
        createdScoring = cloneScoringConfig(scoringConfig);
      } else {
        createdConfig = cloneFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG);
        createdConfig.design.formTitle = params.title;
        if (params.description) createdConfig.design.formSubtitle = params.description;
        createdConfig.design.themePreset = params.themePreset;
        createdScoring = cloneScoringConfig(DEFAULT_SCORING_CONFIG);
      }

      const cfgJson = JSON.stringify(createdConfig);
      const scoreJson = JSON.stringify(createdScoring);

      batch.set(doc(db, 'registrationForms', newId), {
        id: newId,
        title: params.title.slice(0, 180),
        description: params.description.slice(0, 500),
        isActive: true,
        isDefault: params.setAsDefault,
        acceptingResponses: true,
        version: createdConfig.version || 1,
        configJson: cfgJson,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });

      batch.set(doc(db, 'registrationFormScoring', newId), {
        formId: newId,
        version: createdScoring.version || 1,
        configJson: scoreJson,
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });

      if (params.setAsDefault) {
        batch.set(doc(db, 'formConfigs', 'registration'), {
          version: createdConfig.version || 1,
          configJson: cfgJson,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
        batch.set(doc(db, 'formConfigs', 'registrationScoring'), {
          version: createdScoring.version || 1,
          configJson: scoreJson,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      }

      await batch.commit();

      await recordAuditLog({
        action: 'CREATE_REGISTRATION_FORM',
        targetType: 'registrationForms',
        targetId: newId,
        reason: `নতুন নিবন্ধন ফরম তৈরি: ${params.title}`,
        metadata: JSON.stringify({
          template: params.template,
          theme: params.themePreset,
          isDefault: params.setAsDefault,
        }),
      });

      await Promise.all([
        refreshRegistrationForms(),
        params.setAsDefault ? refreshFormConfig() : Promise.resolve(),
        params.setAsDefault ? refreshScoringConfig() : Promise.resolve(),
      ]);

      openFormInEditor({
        id: newId,
        title: params.title,
        description: params.description,
        isActive: true,
        isDefault: params.setAsDefault,
        acceptingResponses: true,
        version: createdConfig.version || 1,
        config: createdConfig,
        updatedBy: actor,
      });
      setDraftScoring(cloneScoringConfig(createdScoring));
      notify(`"${params.title}" ফরমটি তৈরি হয়েছে — এখন ফিল্ড ও ডিজাইন সাজান।`, 'success');
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      handleFirestoreError(err, OperationType.WRITE, 'registrationForms');
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleDuplicateForm = async (source: RegistrationFormRecord) => {
    if (!user) return;
    setGalleryBusy(true);
    try {
      const actor = (user.email || user.uid).slice(0, 160);
      const newId = generateDocId('FRM').slice(0, 48);
      const copyTitle = `${source.title} (কপি)`.slice(0, 180);
      const copyCfg = cloneFormConfig(source.config);
      copyCfg.design.formTitle = copyTitle;
      const srcScoring =
        formScoringsById[source.id] ||
        (source.isDefault ? scoringConfig : DEFAULT_SCORING_CONFIG);

      const batch = writeBatch(db);
      if (registrationForms.length === 0 && source.id === 'default') {
        batch.set(doc(db, 'registrationForms', 'default'), {
          id: 'default',
          title: source.title.slice(0, 180),
          description: (source.description || '').slice(0, 500),
          isActive: true,
          isDefault: true,
          acceptingResponses: source.acceptingResponses,
          version: source.version || 1,
          configJson: JSON.stringify(source.config),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
        batch.set(doc(db, 'registrationFormScoring', 'default'), {
          formId: 'default',
          version: srcScoring.version || 1,
          configJson: JSON.stringify(srcScoring),
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      }

      batch.set(doc(db, 'registrationForms', newId), {
        id: newId,
        title: copyTitle,
        description: (source.description || '').slice(0, 500),
        isActive: true,
        isDefault: false,
        acceptingResponses: true,
        version: copyCfg.version || 1,
        configJson: JSON.stringify(copyCfg),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      batch.set(doc(db, 'registrationFormScoring', newId), {
        formId: newId,
        version: srcScoring.version || 1,
        configJson: JSON.stringify(srcScoring),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      await batch.commit();
      await refreshRegistrationForms();
      notify(`"${copyTitle}" তৈরি হয়েছে।`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'registrationForms');
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleToggleAccepting = async (target: RegistrationFormRecord) => {
    if (!user) return;
    setGalleryBusy(true);
    try {
      const actor = (user.email || user.uid).slice(0, 160);
      const nextVal = !target.acceptingResponses;
      const batch = writeBatch(db);
      batch.set(doc(db, 'registrationForms', target.id), {
        id: target.id,
        title: target.title.slice(0, 180),
        description: (target.description || '').slice(0, 500),
        isActive: true,
        isDefault: target.isDefault,
        acceptingResponses: nextVal,
        version: target.version || 1,
        configJson: JSON.stringify(target.config),
        createdAt: target.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      await batch.commit();
      await refreshRegistrationForms();
      notify(
        nextVal ? 'এই ফরমে আবেদন গ্রহণ চালু করা হয়েছে।' : 'এই ফরমে আবেদন গ্রহণ বন্ধ করা হয়েছে।',
        'info'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `registrationForms/${target.id}`);
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleSetDefaultForm = async (target: RegistrationFormRecord) => {
    if (!user) return;
    setGalleryBusy(true);
    try {
      const actor = (user.email || user.uid).slice(0, 160);
      const batch = writeBatch(db);
      registrationForms.forEach((f) => {
        const shouldBeDefault = f.id === target.id;
        if (f.isDefault !== shouldBeDefault) {
          batch.set(doc(db, 'registrationForms', f.id), {
            id: f.id,
            title: f.title.slice(0, 180),
            description: (f.description || '').slice(0, 500),
            isActive: true,
            isDefault: shouldBeDefault,
            acceptingResponses: f.acceptingResponses,
            version: f.version || 1,
            configJson: JSON.stringify(f.config),
            createdAt: f.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedBy: actor,
          });
        }
      });

      const targetScoring = formScoringsById[target.id] || scoringConfig;
      batch.set(doc(db, 'formConfigs', 'registration'), {
        version: target.config.version || 1,
        configJson: JSON.stringify(target.config),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      batch.set(doc(db, 'formConfigs', 'registrationScoring'), {
        version: targetScoring.version || 1,
        configJson: JSON.stringify(targetScoring),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });
      await batch.commit();

      await Promise.all([
        refreshRegistrationForms(),
        refreshFormConfig(),
        refreshScoringConfig(),
      ]);
      notify(`"${target.title}" এখন মূল পোর্টালের ডিফল্ট ফরম।`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `registrationForms/${target.id}`);
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleDeleteForm = async (target: RegistrationFormRecord) => {
    if (!user || target.isDefault) return;
    setGalleryBusy(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'registrationForms', target.id));
      batch.delete(doc(db, 'registrationFormScoring', target.id));
      await batch.commit();
      await recordAuditLog({
        action: 'DELETE_REGISTRATION_FORM',
        targetType: 'registrationForms',
        targetId: target.id,
        reason: `নিবন্ধন ফরম মুছে ফেলা: ${target.title}`,
      });
      await refreshRegistrationForms();
      notify(`"${target.title}" ফরমটি মুছে ফেলা হয়েছে।`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `registrationForms/${target.id}`);
    } finally {
      setGalleryBusy(false);
    }
  };

  const updateForm = (updater: (prev: RegistrationFormConfig) => RegistrationFormConfig) => {
    setDraftForm((prev) => updater(prev));
    setDirty(true);
  };

  const updateScoring = (
    updater: (prev: RegistrationScoringConfig) => RegistrationScoringConfig
  ) => {
    setDraftScoring((prev) => updater(prev));
    setDirty(true);
  };

  const maxPossibleScore = useMemo(
    () => computeMaxPossibleScore(draftScoring, draftForm),
    [draftScoring, draftForm]
  );

  const visibleFieldsSummary = useMemo(() => {
    const builtInKeys = BUILT_IN_FIELD_ORDER;
    let visible = 0;
    let required = 0;
    builtInKeys.forEach((k) => {
      const f = draftForm.fields[k];
      const secVis = f.section === 'personal' || draftForm.sections[f.section]?.visible;
      if (f.visible && secVis) {
        visible += 1;
        if (f.required) required += 1;
      }
    });
    draftForm.customFields.forEach((cf) => {
      const secVis = cf.section === 'personal' || draftForm.sections[cf.section]?.visible;
      if (cf.visible && secVis) {
        visible += 1;
        if (cf.required) required += 1;
      }
    });
    return {
      total: builtInKeys.length + draftForm.customFields.length,
      visible,
      required,
      customCount: draftForm.customFields.length,
    };
  }, [draftForm]);

  const simulatedScore = useMemo(() => {
    const mockApplicant: Partial<Applicant> = {
      qualifications: simEdu,
      latestEducation: simEdu[simEdu.length - 1] || '',
      deviceOwnership: simDevice,
      computerExperience: simExp,
      regularComputerUse: simRegUse,
      banglaTyping: simBnTyping,
      englishTyping: simEnTyping,
      englishTypingSpeed: simSpeed,
      hasPhoto: true,
    };
    return calculateApplicantScore(mockApplicant, draftScoring, draftForm);
  }, [
    simEdu,
    simDevice,
    simExp,
    simRegUse,
    simBnTyping,
    simEnTyping,
    simSpeed,
    draftScoring,
    draftForm,
  ]);

  const handleSaveAll = async () => {
    if (!user || !activeFormRecord) return;
    const formJson = JSON.stringify(draftForm);
    const scoringJson = JSON.stringify(draftScoring);
    if (formJson.length > 118000 || scoringJson.length > 118000) {
      notify('কনফিগারেশনের আকার সীমা অতিক্রম করেছে। অতিরিক্ত বড় লেখা কমান।', 'error');
      return;
    }

    const finalTitle = (
      draftMetaTitle.trim() ||
      draftForm.design.formTitle.trim() ||
      'নিবন্ধন ফরম'
    ).slice(0, 180);
    const finalDesc = draftMetaDesc.trim().slice(0, 500);
    const targetId = activeFormRecord.id;
    const isDefaultTarget = activeFormRecord.isDefault || registrationForms.length === 0;

    setSaving(true);
    try {
      const actor = (user.email || user.uid).slice(0, 160);
      const batch = writeBatch(db);

      // Persist multi-form public schema document
      batch.set(doc(db, 'registrationForms', targetId), {
        id: targetId,
        title: finalTitle,
        description: finalDesc,
        isActive: true,
        isDefault: isDefaultTarget,
        acceptingResponses: draftAccepting,
        version: draftForm.version || 1,
        configJson: formJson,
        createdAt: activeFormRecord.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });

      // Persist strictly Admin-Only isolated scoring rubric per form
      batch.set(doc(db, 'registrationFormScoring', targetId), {
        formId: targetId,
        version: draftScoring.version || 1,
        configJson: scoringJson,
        updatedAt: serverTimestamp(),
        updatedBy: actor,
      });

      // Keep legacy default formConfigs in sync whenever saving the default form
      if (isDefaultTarget) {
        batch.set(doc(db, 'formConfigs', 'registration'), {
          version: draftForm.version || 1,
          configJson: formJson,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
        batch.set(doc(db, 'formConfigs', 'registrationScoring'), {
          version: draftScoring.version || 1,
          configJson: scoringJson,
          updatedAt: serverTimestamp(),
          updatedBy: actor,
        });
      }

      await batch.commit();

      await recordAuditLog({
        action: 'UPDATE_REGISTRATION_FORM_CONFIG',
        targetType: 'registrationForms',
        targetId,
        reason: `নিবন্ধন ফরম হালনাগাদ: ${finalTitle}`,
        metadata: JSON.stringify({
          theme: draftForm.design.themePreset,
          layout: draftForm.design.layoutStyle,
          visibleFields: visibleFieldsSummary.visible,
          requiredFields: visibleFieldsSummary.required,
          customFields: visibleFieldsSummary.customCount,
          scoringEnabled: draftScoring.enabled,
          maxPossibleScore,
          acceptingResponses: draftAccepting,
          isDefault: isDefaultTarget,
        }),
      });

      await Promise.all([
        refreshRegistrationForms(),
        refreshFormConfig(),
        refreshScoringConfig(),
      ]);
      setDirty(false);
      notify(`"${finalTitle}" ফরম ও স্কোরিং সফলভাবে সংরক্ষিত হয়েছে।`, 'success');
    } catch (err) {
      if (isQuotaExceededError(err)) setQuotaExceeded(true);
      try {
        handleFirestoreError(err, OperationType.WRITE, `registrationForms/${targetId}`);
      } catch {
        notify('সেটিংস সংরক্ষণ করা যায়নি। আপনার অ্যাডমিন অনুমতি যাচাই করুন।', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReset = () => {
    setDraftForm(cloneFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG));
    setDraftScoring(cloneScoringConfig(DEFAULT_SCORING_CONFIG));
    setDirty(true);
    setResetOpen(false);
    notify('ডিফল্ট সেটিংস লোড করা হয়েছে। স্থায়ী করতে "সংরক্ষণ করুন" বাটনে ক্লিক করুন।', 'info');
  };

  const moveSection = (secId: FormSectionId, dir: -1 | 1) => {
    updateForm((prev) => {
      const idx = prev.sectionOrder.indexOf(secId);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.sectionOrder.length) return prev;
      const order = [...prev.sectionOrder];
      [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
      return { ...prev, sectionOrder: order };
    });
  };

  const toggleSectionAllFields = (secId: FormSectionId, show: boolean) => {
    updateForm((prev) => {
      const nextFields = { ...prev.fields };
      BUILT_IN_FIELD_ORDER.forEach((key) => {
        const f = nextFields[key];
        if (f.section === secId && !f.locked) {
          nextFields[key] = {
            ...f,
            visible: show,
            required: show ? f.required : false,
          };
        }
      });
      const nextCustom = prev.customFields.map((cf) =>
        cf.section === secId
          ? { ...cf, visible: show, required: show ? cf.required : false }
          : cf
      );
      return { ...prev, fields: nextFields, customFields: nextCustom };
    });
  };

  const openAddCustomField = (section: FormSectionId) => {
    setCustomDraft({ ...EMPTY_CUSTOM_DRAFT, section });
    setCustomModalOpen(true);
  };

  const openEditCustomField = (cf: CustomFieldDef) => {
    setCustomDraft({
      id: cf.id,
      section: cf.section,
      label: cf.label,
      placeholder: cf.placeholder,
      helpText: cf.helpText,
      type: cf.type,
      optionsText: cf.options.join(', '),
      required: cf.required,
      colSpan: cf.colSpan,
    });
    setCustomModalOpen(true);
  };

  const handleSaveCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    const label = customDraft.label.trim();
    if (!label) {
      notify('নতুন ফিল্ডের নাম (Label) লিখুন।', 'warning');
      return;
    }
    const needsOptions = customDraft.type === 'select' || customDraft.type === 'radio';
    const options = needsOptions
      ? customDraft.optionsText
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20)
      : [];
    if (needsOptions && options.length < 2) {
      notify('ড্রপডাউন বা রেডিও ফিল্ডের জন্য কমা (,) দিয়ে কমপক্ষে ২টি অপশন লিখুন।', 'warning');
      return;
    }

    if (!customDraft.id && draftForm.customFields.length >= 25) {
      notify('সর্বোচ্চ ২৫টি কাস্টম ফিল্ড যুক্ত করা যাবে।', 'warning');
      return;
    }

    const id = customDraft.id || `cf_${Date.now().toString(36)}`;
    const nextItem: CustomFieldDef = {
      id,
      section: customDraft.section,
      label: label.slice(0, 180),
      placeholder: customDraft.placeholder.trim().slice(0, 200),
      helpText: customDraft.helpText.trim().slice(0, 260),
      type: customDraft.type,
      options,
      visible: true,
      required: customDraft.required,
      colSpan: customDraft.colSpan,
    };

    updateForm((prev) => {
      const exists = prev.customFields.some((c) => c.id === id);
      return {
        ...prev,
        customFields: exists
          ? prev.customFields.map((c) => (c.id === id ? { ...nextItem, visible: c.visible } : c))
          : [...prev.customFields, nextItem],
      };
    });

    setCustomModalOpen(false);
    notify(
      customDraft.id ? 'কাস্টম ফিল্ড হালনাগাদ হয়েছে।' : 'নতুন কাস্টম ফিল্ড যুক্ত হয়েছে।',
      'success'
    );
  };

  const deleteCustomField = (id: string) => {
    updateForm((prev) => ({
      ...prev,
      customFields: prev.customFields.filter((c) => c.id !== id),
    }));
    updateScoring((prev) => {
      const nextOpts = { ...prev.customFieldOptionPoints };
      const nextFilled = { ...prev.customFieldFilledPoints };
      delete nextOpts[id];
      delete nextFilled[id];
      return {
        ...prev,
        customFieldOptionPoints: nextOpts,
        customFieldFilledPoints: nextFilled,
      };
    });
  };

  const numInput = (value: number, onChange: (v: number) => void, ariaLabel?: string) => (
    <input
      type="number"
      step="0.5"
      min={-50}
      max={500}
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        onChange(Number.isFinite(parsed) ? parsed : 0);
      }}
      className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-xs font-semibold tabular-nums text-slate-900 focus:border-[#0F294A] focus:outline-none"
    />
  );

  const subTabs: { id: BuilderSubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'fields', label: 'ফিল্ড ও দৃশ্যমানতা', icon: CheckSquare },
    { id: 'design', label: 'ডিজাইন ও লেআউট', icon: Palette },
    { id: 'scoring', label: 'স্কোরিং নিয়মাবলি', icon: Calculator },
    { id: 'preview', label: 'লাইভ প্রিভিউ', icon: Eye },
  ];

  if (viewMode === 'gallery') {
    return (
      <RegistrationFormsGallery
        forms={managedForms}
        scoringsById={formScoringsById}
        fallbackDefaultScoring={scoringConfig}
        applicants={applicants}
        busy={galleryBusy}
        onEditForm={openFormInEditor}
        onCreateForm={handleCreateNewForm}
        onDuplicateForm={handleDuplicateForm}
        onToggleAccepting={handleToggleAccepting}
        onSetDefault={handleSetDefaultForm}
        onDeleteForm={handleDeleteForm}
        onCopyLink={handleCopyFormLink}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Multi-form Switcher Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setViewMode('gallery')}
            className="inline-flex items-center gap-1.5 font-semibold text-[#0F294A] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <LayoutGrid className="w-3.5 h-3.5" />
            সকল ফরম ({toBnDigits(managedForms.length)})
          </button>
          <span className="text-slate-300">/</span>
          <select
            value={activeFormRecord?.id || 'default'}
            onChange={(e) => {
              const target = managedForms.find((f) => f.id === e.target.value);
              if (target) openFormInEditor(target);
            }}
            aria-label="ফরম পরিবর্তন করুন"
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 max-w-[260px]"
          >
            {managedForms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title} {f.isDefault ? '(ডিফল্ট)' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
            <input
              type="checkbox"
              checked={draftAccepting}
              onChange={(e) => {
                setDraftAccepting(e.target.checked);
                setDirty(true);
              }}
              className="rounded border-slate-300 text-[#15803D]"
            />
            {draftAccepting ? (
              <span className="text-[#15803D] font-semibold">আবেদন গ্রহণ চালু</span>
            ) : (
              <span className="text-amber-700 font-semibold">আবেদন গ্রহণ বন্ধ</span>
            )}
          </label>
          {activeFormRecord && (
            <button
              type="button"
              onClick={() => handleCopyFormLink(activeFormRecord)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Link2 className="w-3.5 h-3.5" />
              লিংক কপি
            </button>
          )}
        </div>
      </div>

      {/* Top Action Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={draftMetaTitle}
              maxLength={180}
              onChange={(e) => {
                setDraftMetaTitle(e.target.value);
                setDirty(true);
              }}
              placeholder="ফরমের নাম..."
              className="text-base font-bold text-[#0F294A] border-b border-transparent hover:border-slate-300 focus:border-[#0F294A] focus:outline-none bg-transparent min-w-[220px] max-w-md"
            />
            {activeFormRecord?.isDefault && (
              <span className="text-[11px] font-bold text-[#0F294A]">★ ডিফল্ট ফরম</span>
            )}
          </div>
          <p className="text-xs text-slate-500 tabular-nums">
            দৃশ্যমান ফিল্ড: {toBnDigits(visibleFieldsSummary.visible)} /{' '}
            {toBnDigits(visibleFieldsSummary.total)} · বাধ্যতামূলক:{' '}
            {toBnDigits(visibleFieldsSummary.required)} · কাস্টম ফিল্ড:{' '}
            {toBnDigits(visibleFieldsSummary.customCount)} · সর্বোচ্চ স্কোর:{' '}
            <strong className="text-[#0F294A]">
              {draftScoring.enabled ? formatScoreBn(maxPossibleScore) : 'বন্ধ'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {dirty && (
            <span className="text-xs font-semibold text-amber-700 mr-1">
              অসংরক্ষিত পরিবর্তন রয়েছে
            </span>
          )}
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            ডিফল্ট রিসেট
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveAll()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B66] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#0F294A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: FIELDS & VISIBILITY ==================== */}
      {subTab === 'fields' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600">
            <span>
              টিক চিহ্ন দিয়ে নিয়ন্ত্রণ করুন শিক্ষার্থীরা কোন কোন ফিল্ড দেখবে এবং কোনটি পূরণ করা বাধ্যতামূলক (
              <strong className="text-[#B91C1C]">*</strong>) হবে। নাম ও মোবাইল নম্বর সিস্টেম নিরাপত্তার জন্য লক করা থাকে।
            </span>
            <button
              type="button"
              onClick={() => openAddCustomField('additional')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#173B66] shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              নতুন ফিল্ড যুক্ত করুন
            </button>
          </div>

          {draftForm.sectionOrder.map((secId, secIdx) => {
            const sec = draftForm.sections[secId];
            const isPersonal = secId === 'personal';
            const isOpen = expandedSections[secId];
            const secBuiltInKeys = BUILT_IN_FIELD_ORDER.filter(
              (k) => draftForm.fields[k].section === secId
            );
            const secCustomFields = draftForm.customFields.filter((cf) => cf.section === secId);
            const shownCount =
              secBuiltInKeys.filter((k) => draftForm.fields[k].visible).length +
              secCustomFields.filter((c) => c.visible).length;
            const totalInSec = secBuiltInKeys.length + secCustomFields.length;

            return (
              <div
                key={secId}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                {/* Section Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-3 border-b border-slate-200">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <label
                      className="inline-flex items-center gap-2 cursor-pointer shrink-0"
                      title={
                        isPersonal
                          ? 'ব্যক্তিগত তথ্য সেকশন সর্বদা দৃশ্যমান থাকবে'
                          : 'সম্পূর্ণ সেকশন দেখান/লুকান'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={sec.visible}
                        disabled={isPersonal}
                        onChange={(e) =>
                          updateForm((prev) => ({
                            ...prev,
                            sections: {
                              ...prev.sections,
                              [secId]: { ...prev.sections[secId], visible: e.target.checked },
                            },
                          }))
                        }
                        className="h-4 w-4 accent-[#0F294A] disabled:opacity-60"
                      />
                    </label>
                    <input
                      type="text"
                      value={sec.title}
                      maxLength={140}
                      onChange={(e) =>
                        updateForm((prev) => ({
                          ...prev,
                          sections: {
                            ...prev.sections,
                            [secId]: { ...prev.sections[secId], title: e.target.value },
                          },
                        }))
                      }
                      className="min-w-[160px] flex-1 max-w-sm rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-bold text-[#0F294A] hover:border-slate-300 focus:border-[#0F294A] focus:bg-white focus:outline-none"
                    />
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">
                      {toBnDigits(shownCount)}/{toBnDigits(totalInSec)} দৃশ্যমান
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openAddCustomField(secId)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F294A] hover:bg-slate-100"
                    >
                      <Plus className="h-3 w-3" />
                      ফিল্ড যোগ
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSectionAllFields(secId, true)}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                    >
                      সব টিক
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSectionAllFields(secId, false)}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                    >
                      সব বাদ
                    </button>
                    <button
                      type="button"
                      disabled={secIdx === 0}
                      onClick={() => moveSection(secId, -1)}
                      className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                      title="উপরে নিন"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={secIdx === draftForm.sectionOrder.length - 1}
                      onClick={() => moveSection(secId, 1)}
                      className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                      title="নিচে নিন"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSections((p) => ({ ...p, [secId]: !p[secId] }))
                      }
                      className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
                      aria-label={isOpen ? 'সংকুচিত করুন' : 'বিস্তারিত দেখুন'}
                    >
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className={sec.visible ? '' : 'opacity-50'}>
                    <div className="px-4 py-2.5 border-b border-slate-100 bg-white">
                      <input
                        type="text"
                        value={sec.subtitle}
                        maxLength={300}
                        placeholder="সেকশনের সহায়ক বিবরণ (ঐচ্ছিক)"
                        onChange={(e) =>
                          updateForm((prev) => ({
                            ...prev,
                            sections: {
                              ...prev.sections,
                              [secId]: { ...prev.sections[secId], subtitle: e.target.value },
                            },
                          }))
                        }
                        className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 focus:border-[#0F294A] focus:outline-none"
                      />
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50/60 border-b border-slate-100 text-slate-500">
                          <tr>
                            <th className="py-2 px-3 text-center w-24">স্টুডেন্ট দেখবে</th>
                            <th className="py-2 px-3 text-center w-24">বাধ্যতামূলক (*)</th>
                            <th className="py-2 px-3 text-left">ফিল্ডের নাম (সম্পাদনযোগ্য)</th>
                            <th className="py-2 px-3 text-left hidden md:table-cell w-64">
                              প্লেসহোল্ডার / নির্দেশনা
                            </th>
                            <th className="py-2 px-3 text-right w-20">ধরন</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {secBuiltInKeys.map((key) => {
                            const field = draftForm.fields[key];
                            const locked = Boolean(field.locked);
                            return (
                              <tr
                                key={key}
                                className={field.visible ? 'hover:bg-slate-50/70' : 'bg-slate-50/40 text-slate-400'}
                              >
                                <td className="py-2 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={field.visible}
                                    disabled={locked}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      updateForm((prev) => ({
                                        ...prev,
                                        fields: {
                                          ...prev.fields,
                                          [key]: {
                                            ...prev.fields[key],
                                            visible: checked,
                                            required: checked ? prev.fields[key].required : false,
                                          },
                                        },
                                      }));
                                    }}
                                    className="h-4 w-4 accent-[#0F294A] cursor-pointer disabled:cursor-not-allowed"
                                    aria-label={`${field.label} দৃশ্যমান`}
                                  />
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={field.required}
                                    disabled={locked || !field.visible}
                                    onChange={(e) =>
                                      updateForm((prev) => ({
                                        ...prev,
                                        fields: {
                                          ...prev.fields,
                                          [key]: {
                                            ...prev.fields[key],
                                            required: e.target.checked,
                                          },
                                        },
                                      }))
                                    }
                                    className="h-4 w-4 accent-[#B91C1C] cursor-pointer disabled:cursor-not-allowed"
                                    aria-label={`${field.label} বাধ্যতামূলক`}
                                  />
                                </td>
                                <td className="py-2 px-3">
                                  <input
                                    type="text"
                                    value={field.label}
                                    maxLength={220}
                                    onChange={(e) =>
                                      updateForm((prev) => ({
                                        ...prev,
                                        fields: {
                                          ...prev.fields,
                                          [key]: { ...prev.fields[key], label: e.target.value },
                                        },
                                      }))
                                    }
                                    className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-xs font-medium text-slate-800 hover:border-slate-200 focus:border-[#0F294A] focus:bg-white focus:outline-none"
                                  />
                                </td>
                                <td className="py-2 px-3 hidden md:table-cell">
                                  {field.placeholder !== undefined ? (
                                    <input
                                      type="text"
                                      value={field.placeholder || ''}
                                      maxLength={220}
                                      placeholder="প্লেসহোল্ডার..."
                                      onChange={(e) =>
                                        updateForm((prev) => ({
                                          ...prev,
                                          fields: {
                                            ...prev.fields,
                                            [key]: {
                                              ...prev.fields[key],
                                              placeholder: e.target.value,
                                            },
                                          },
                                        }))
                                      }
                                      className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-xs text-slate-500 hover:border-slate-200 focus:border-[#0F294A] focus:bg-white focus:outline-none"
                                    />
                                  ) : (
                                    <span className="text-slate-300 px-2">—</span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap text-[11px] text-slate-400">
                                  {locked ? (
                                    <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                                      <Lock className="h-3 w-3" /> মূল
                                    </span>
                                  ) : (
                                    'স্ট্যান্ডার্ড'
                                  )}
                                </td>
                              </tr>
                            );
                          })}

                          {/* Custom Fields inside this section */}
                          {secCustomFields.map((cf) => (
                            <tr key={cf.id} className="bg-[#F8FAFC] hover:bg-slate-100/70">
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={cf.visible}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    updateForm((prev) => ({
                                      ...prev,
                                      customFields: prev.customFields.map((item) =>
                                        item.id === cf.id
                                          ? {
                                              ...item,
                                              visible: checked,
                                              required: checked ? item.required : false,
                                            }
                                          : item
                                      ),
                                    }));
                                  }}
                                  className="h-4 w-4 accent-[#0F294A] cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={cf.required}
                                  disabled={!cf.visible}
                                  onChange={(e) =>
                                    updateForm((prev) => ({
                                      ...prev,
                                      customFields: prev.customFields.map((item) =>
                                        item.id === cf.id
                                          ? { ...item, required: e.target.checked }
                                          : item
                                      ),
                                    }))
                                  }
                                  className="h-4 w-4 accent-[#B91C1C] cursor-pointer disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <p className="font-semibold text-[#0F294A] px-2">
                                  {cf.label}
                                  <span className="ml-1.5 font-normal text-slate-500">
                                    · কাস্টম ({cf.type})
                                  </span>
                                </p>
                                {cf.options.length > 0 && (
                                  <p className="text-[11px] text-slate-500 px-2">
                                    অপশন: {cf.options.join(' · ')}
                                  </p>
                                )}
                              </td>
                              <td className="py-2 px-3 hidden md:table-cell text-slate-500 px-2">
                                {cf.placeholder || '—'}
                              </td>
                              <td className="py-2 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditCustomField(cf)}
                                    className="p-1 text-slate-500 hover:text-[#0F294A]"
                                    title="সম্পাদনা"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteCustomField(cf.id)}
                                    className="p-1 text-slate-400 hover:text-[#B91C1C]"
                                    title="মুছে ফেলুন"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== TAB 2: DESIGN & LAYOUT ==================== */}
      {subTab === 'design' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
            <h3 className="text-sm font-bold text-[#0F294A] border-b border-slate-100 pb-3">
              রঙের থিম ও ভিজ্যুয়াল স্টাইল
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                থিম কালার নির্বাচন করুন
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {(Object.keys(FORM_THEME_PRESETS) as FormThemePreset[]).map((key) => {
                  const preset = FORM_THEME_PRESETS[key];
                  const selected = draftForm.design.themePreset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        updateForm((prev) => ({
                          ...prev,
                          design: { ...prev.design, themePreset: key },
                        }))
                      }
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#0F294A] bg-slate-50 text-slate-900 ring-1 ring-[#0F294A]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`h-5 w-5 rounded-full shrink-0 border border-black/10 ${preset.primaryBg}`}
                      />
                      <span className="truncate">{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ফরম লেআউট মোড
                </label>
                <select
                  value={draftForm.design.layoutStyle}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: {
                        ...prev.design,
                        layoutStyle: e.target.value === 'stepped' ? 'stepped' : 'single_page',
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
                >
                  <option value="single_page">এক পাতায় সকল ধাপ (Single Page)</option>
                  <option value="stepped">ধাপভিত্তিক উইজার্ড (Multi-Step)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  কলাম গ্রিড (ডেস্কটপ)
                </label>
                <select
                  value={draftForm.design.columns}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: { ...prev.design, columns: Number(e.target.value) === 1 ? 1 : 2 },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
                >
                  <option value={2}>দুই কলাম (প্রস্তাবিত)</option>
                  <option value={1}>এক কলাম (সরল উল্লম্ব)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  হেডার ডিজাইন
                </label>
                <select
                  value={draftForm.design.headerStyle}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: {
                        ...prev.design,
                        headerStyle: e.target.value as 'clean' | 'banner' | 'centered',
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
                >
                  <option value="clean">পরিষ্কার সাদা (Classic Clean)</option>
                  <option value="banner">গাঢ় রঙিন ব্যানার (Banner)</option>
                  <option value="centered">কেন্দ্রস্থিত দাপ্তরিক (Centered)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  কার্ড / সেকশন স্টাইল
                </label>
                <select
                  value={draftForm.design.cardStyle}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: {
                        ...prev.design,
                        cardStyle: e.target.value as 'bordered' | 'elevated' | 'flat',
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
                >
                  <option value="bordered">বর্ডারযুক্ত সাদা (Bordered)</option>
                  <option value="elevated">হালকা ছায়াযুক্ত (Elevated)</option>
                  <option value="flat">সমতল হালকা স্লেট (Flat)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ফিল্ডের ঘনত্ব (Spacing)
                </label>
                <select
                  value={draftForm.design.spacing}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: {
                        ...prev.design,
                        spacing: e.target.value === 'compact' ? 'compact' : 'comfortable',
                      },
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
                >
                  <option value="comfortable">স্বাচ্ছন্দ্যময় (Comfortable)</option>
                  <option value="compact">সংক্ষিপ্ত (Compact)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftForm.design.showLogo}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: { ...prev.design, showLogo: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-[#0F294A]"
                />
                ফরমের হেডারে কার্যালয়ের লোগো/প্রতীক দেখান
              </label>
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftForm.design.showSectionNumbers}
                  onChange={(e) =>
                    updateForm((prev) => ({
                      ...prev,
                      design: { ...prev.design, showSectionNumbers: e.target.checked },
                    }))
                  }
                  className="h-4 w-4 accent-[#0F294A]"
                />
                সেকশনের আগে ক্রমিক নম্বর (০১., ০২., ০৩.) দেখান
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-bold text-[#0F294A] border-b border-slate-100 pb-3">
              শিরোনাম, নির্দেশনা ও বাটনের লেখা
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ফরমের মূল শিরোনাম
              </label>
              <input
                type="text"
                maxLength={180}
                value={draftForm.design.formTitle}
                onChange={(e) =>
                  updateForm((prev) => ({
                    ...prev,
                    design: { ...prev.design, formTitle: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                উপশিরোনাম / নির্দেশনা
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={draftForm.design.formSubtitle}
                onChange={(e) =>
                  updateForm((prev) => ({
                    ...prev,
                    design: { ...prev.design, formSubtitle: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                বাধ্যতামূলক ঘোষণাপত্রের লেখা
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={draftForm.design.declarationText}
                onChange={(e) =>
                  updateForm((prev) => ({
                    ...prev,
                    design: { ...prev.design, declarationText: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                সাবমিট বাটনের লেখা
              </label>
              <input
                type="text"
                maxLength={60}
                value={draftForm.design.submitButtonText}
                onChange={(e) =>
                  updateForm((prev) => ({
                    ...prev,
                    design: { ...prev.design, submitButtonText: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setSubTab('preview')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-[#0F294A] hover:bg-slate-100"
              >
                <Eye className="h-3.5 w-3.5" />
                লাইভ প্রিভিউ দেখুন →
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 3: SCORING RULES ==================== */}
      {subTab === 'scoring' && (
        <div className="space-y-5">
          {/* Master Scoring Toggle & Threshold */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <label className="inline-flex items-center gap-2.5 text-sm font-bold text-slate-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftScoring.enabled}
                  onChange={(e) =>
                    updateScoring((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#0F294A]"
                />
                আবেদন ফরমের তথ্যের উপর স্বয়ংক্রিয় স্ক্রিনিং স্কোরিং চালু রাখুন
              </label>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="h-3.5 w-3.5 text-[#15803D] shrink-0" />
                স্কোরিং নিয়মাবলি শুধুমাত্র অ্যাডমিনদের জন্য আলাদাভাবে সংরক্ষিত থাকে; শিক্ষার্থীরা ব্রাউজার থেকে দেখতে পারবে না।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="text-xs font-medium text-slate-600">ন্যূনতম বাছাই স্কোর:</span>
                {numInput(
                  draftScoring.passThreshold,
                  (v) => updateScoring((prev) => ({ ...prev, passThreshold: Math.max(0, v) })),
                  'ন্যূনতম বাছাই স্কোর'
                )}
              </div>
              <div className="rounded-lg border border-slate-200 bg-[#F2F6FA] px-3.5 py-2 text-xs">
                <span className="text-slate-500">সর্বোচ্চ সম্ভাব্য: </span>
                <strong className="text-sm text-[#0F294A] tabular-nums">
                  {formatScoreBn(maxPossibleScore)}
                </strong>
              </div>
            </div>
          </div>

          {/* Education + Device & Computer Experience */}
          <div className={`grid grid-cols-1 lg:grid-cols-2 gap-5 ${draftScoring.enabled ? '' : 'opacity-50 pointer-events-none'}`}>
            {/* Education Scoring */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F294A]">শিক্ষাগত যোগ্যতা স্কোর</h3>
                  <p className="text-[11px] text-slate-500">
                    যেমন: SSC ১, HSC ২, Honours ৩, Masters ৪
                  </p>
                </div>
                <select
                  value={draftScoring.educationMode}
                  onChange={(e) =>
                    updateScoring((prev) => ({
                      ...prev,
                      educationMode: e.target.value === 'sum' ? 'sum' : 'highest',
                    }))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="highest">সর্বোচ্চ ডিগ্রির স্কোর ধরবে</option>
                  <option value="sum">সব নির্বাচিত ডিগ্রির যোগফল</option>
                </select>
              </div>
              <div className="divide-y divide-slate-100">
                {QUALIFICATION_OPTIONS.map((q) => (
                  <div key={q} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-slate-800">{q}</span>
                    {numInput(
                      draftScoring.educationPoints[q] ?? 0,
                      (v) =>
                        updateScoring((prev) => ({
                          ...prev,
                          educationPoints: { ...prev.educationPoints, [q]: v },
                        })),
                      q
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Device Ownership */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-[#0F294A]">ল্যাপটপ / ডেস্কটপ কম্পিউটার</h3>
                <p className="text-[11px] text-slate-500">যেমন: নিজস্ব ল্যাপটপ/কম্পিউটার থাকলে ২</p>
              </div>
              <div className="divide-y divide-slate-100">
                {DEVICE_OPTIONS.map((opt) => (
                  <div key={opt} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-slate-800">{opt}</span>
                    {numInput(
                      draftScoring.devicePoints[opt] ?? 0,
                      (v) =>
                        updateScoring((prev) => ({
                          ...prev,
                          devicePoints: { ...prev.devicePoints, [opt]: v },
                        })),
                      opt
                    )}
                  </div>
                ))}
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  নিয়মিত কম্পিউটার ব্যবহার
                </p>
                <div className="flex items-center gap-5 text-xs">
                  {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                    <div key={opt} className="flex items-center gap-2">
                      <span className="text-slate-700">{opt}:</span>
                      {numInput(draftScoring.regularUsePoints[opt] ?? 0, (v) =>
                        updateScoring((prev) => ({
                          ...prev,
                          regularUsePoints: { ...prev.regularUsePoints, [opt]: v },
                        }))
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Computer Experience */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-[#0F294A]">কম্পিউটার পরিচালনার অভিজ্ঞতা</h3>
                <p className="text-[11px] text-slate-500">যেমন: কম্পিউটার স্কিল থাকলে ২</p>
              </div>
              <div className="divide-y divide-slate-100">
                {EXPERIENCE_OPTIONS.map((opt) => (
                  <div key={opt} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-slate-800">{opt}</span>
                    {numInput(draftScoring.experiencePoints[opt] ?? 0, (v) =>
                      updateScoring((prev) => ({
                        ...prev,
                        experiencePoints: { ...prev.experiencePoints, [opt]: v },
                      }))
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Typing Skills */}
            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F294A]">টাইপিং দক্ষতা স্কোর</h3>
                  <p className="text-[11px] text-slate-500">যেমন: টাইপিং পারলে ২</p>
                </div>
                <select
                  value={draftScoring.typingMode}
                  onChange={(e) =>
                    updateScoring((prev) => ({
                      ...prev,
                      typingMode: e.target.value === 'separate' ? 'separate' : 'any',
                    }))
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="any">যেকোনো একটি পারলেই নম্বর</option>
                  <option value="separate">বাংলা ও ইংরেজি আলাদা নম্বর</option>
                </select>
              </div>

              {draftScoring.typingMode === 'any' ? (
                <div className="flex items-center justify-between rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-slate-800">
                    বাংলা অথবা ইংরেজি টাইপিং পারলে (হ্যাঁ)
                  </span>
                  {numInput(draftScoring.typingAnyPoints, (v) =>
                    updateScoring((prev) => ({ ...prev, typingAnyPoints: v }))
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <p className="font-semibold text-slate-800">বাংলা টাইপিং</p>
                    {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                      <div key={opt} className="flex items-center justify-between">
                        <span>{opt}</span>
                        {numInput(draftScoring.banglaTypingPoints[opt] ?? 0, (v) =>
                          updateScoring((prev) => ({
                            ...prev,
                            banglaTypingPoints: { ...prev.banglaTypingPoints, [opt]: v },
                          }))
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <p className="font-semibold text-slate-800">ইংরেজি টাইপিং</p>
                    {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                      <div key={opt} className="flex items-center justify-between">
                        <span>{opt}</span>
                        {numInput(draftScoring.englishTypingPoints[opt] ?? 0, (v) =>
                          updateScoring((prev) => ({
                            ...prev,
                            englishTypingPoints: { ...prev.englishTypingPoints, [opt]: v },
                          }))
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-700 mb-1.5">
                  ইংরেজি টাইপিং গতি (অতিরিক্ত নম্বর)
                </p>
                <div className="divide-y divide-slate-100">
                  {TYPING_SPEED_OPTIONS.map((opt) => (
                    <div key={opt} className="flex items-center justify-between py-1.5 text-xs">
                      <span className="text-slate-700">{opt}</span>
                      {numInput(draftScoring.typingSpeedPoints[opt] ?? 0, (v) =>
                        updateScoring((prev) => ({
                          ...prev,
                          typingSpeedPoints: { ...prev.typingSpeedPoints, [opt]: v },
                        }))
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* 9 Skill Questions Scoring Table */}
          <section
            className={`rounded-xl border border-slate-200 bg-white overflow-hidden ${
              draftScoring.enabled ? '' : 'opacity-50 pointer-events-none'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-sm font-bold text-[#0F294A]">
                  কম্পিউটার ও ফ্রিল্যান্সিং দক্ষতা প্রশ্নসমূহের স্কোর (৯টি প্রশ্ন)
                </h3>
                <p className="text-[11px] text-slate-500">
                  প্রতিটি প্রশ্নে হ্যাঁ / মোটামুটি / না উত্তরের জন্য আলাদা নম্বর বসাতে পারবেন
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateScoring((prev) => {
                      const next = { ...prev.skillPoints };
                      SKILL_QUESTIONS.forEach((sq) => {
                        next[sq.key] = { হ্যাঁ: 1, মোটামুটি: 0.5, না: 0 };
                      });
                      return { ...prev, skillPoints: next };
                    })
                  }
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F294A] hover:bg-slate-100"
                >
                  সব &ldquo;হ্যাঁ&rdquo; = ১, &ldquo;মোটামুটি&rdquo; = ০.৫
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateScoring((prev) => {
                      const next = { ...prev.skillPoints };
                      SKILL_QUESTIONS.forEach((sq) => {
                        next[sq.key] = { হ্যাঁ: 0, মোটামুটি: 0, না: 0 };
                      });
                      return { ...prev, skillPoints: next };
                    })
                  }
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100"
                >
                  সব ০
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-100 text-slate-500 bg-white">
                  <tr>
                    <th className="py-2 px-4 text-left">প্রশ্ন</th>
                    <th className="py-2 px-3 text-center w-24">হ্যাঁ</th>
                    <th className="py-2 px-3 text-center w-24">মোটামুটি</th>
                    <th className="py-2 px-3 text-center w-24">না</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {SKILL_QUESTIONS.map((sq) => {
                    const label =
                      draftForm.fields[`skill_${sq.key}` as BuiltInFieldKey]?.label || sq.label;
                    const row = draftScoring.skillPoints[sq.key] || { হ্যাঁ: 0, মোটামুটি: 0, না: 0 };
                    return (
                      <tr key={sq.key}>
                        <td className="py-2 px-4 text-slate-800">{label}</td>
                        {(['হ্যাঁ', 'মোটামুটি', 'না'] as TriSkillOption[]).map((opt) => (
                          <td key={opt} className="py-2 px-3 text-center">
                            {numInput(row[opt] ?? 0, (v) =>
                              updateScoring((prev) => ({
                                ...prev,
                                skillPoints: {
                                  ...prev.skillPoints,
                                  [sq.key]: { ...row, [opt]: v },
                                },
                              }))
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Commitment & Bonus Filled Points */}
          <div
            className={`grid grid-cols-1 lg:grid-cols-2 gap-5 ${
              draftScoring.enabled ? '' : 'opacity-50 pointer-events-none'
            }`}
          >
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h3 className="text-sm font-bold text-[#0F294A]">প্রশিক্ষণ অঙ্গীকার স্কোর</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-100 text-slate-500">
                    <tr>
                      <th className="py-2 px-4 text-left">অঙ্গীকার</th>
                      <th className="py-2 px-2 text-center w-20">হ্যাঁ</th>
                      <th className="py-2 px-2 text-center w-20">না</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {COMMITMENT_QUESTIONS.map((cq) => {
                      const label =
                        draftForm.fields[`commit_${cq.key}` as BuiltInFieldKey]?.label || cq.label;
                      const row = draftScoring.commitmentPoints[cq.key] || { হ্যাঁ: 0, না: 0 };
                      return (
                        <tr key={cq.key}>
                          <td className="py-2 px-4 text-slate-800">{label}</td>
                          {(['হ্যাঁ', 'না'] as YesNoOption[]).map((opt) => (
                            <td key={opt} className="py-2 px-2 text-center">
                              {numInput(row[opt] ?? 0, (v) =>
                                updateScoring((prev) => ({
                                  ...prev,
                                  commitmentPoints: {
                                    ...prev.commitmentPoints,
                                    [cq.key]: { ...row, [opt]: v },
                                  },
                                }))
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-[#0F294A]">
                  অতিরিক্ত ফিল্ড পূরণ ও অগ্রাধিকার নম্বর
                </h3>
                <p className="text-[11px] text-slate-500">
                  তথ্য প্রদান করলে বা নির্দিষ্ট কোটায় অতিরিক্ত নম্বর (ঐচ্ছিক)
                </p>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {[
                  { key: 'photo' as const, label: 'পাসপোর্ট ছবি আপলোড করলে' },
                  { key: 'nidOrBirthReg' as const, label: 'NID / জন্মনিবন্ধন নম্বর দিলে' },
                  { key: 'email' as const, label: 'ই-মেইল ঠিকানা দিলে' },
                  { key: 'gpa' as const, label: 'GPA / ফলাফল উল্লেখ করলে' },
                  { key: 'specialSkills' as const, label: 'বিশেষ দক্ষতা উল্লেখ করলে' },
                  { key: 'motivation' as const, label: 'আগ্রহের কারণ লিখলে' },
                ].map((item) => (
                  <div key={item.key} className="flex items-center justify-between py-2">
                    <span className="text-slate-800">{item.label}</span>
                    {numInput(draftScoring.filledBonusPoints[item.key] ?? 0, (v) =>
                      updateScoring((prev) => ({
                        ...prev,
                        filledBonusPoints: { ...prev.filledBonusPoints, [item.key]: v },
                      }))
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-semibold text-slate-700 mb-2">লিঙ্গ ভিত্তিক অগ্রাধিকার</p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {(['পুরুষ', 'নারী', 'অন্যান্য'] as const).map((g) => (
                    <div
                      key={g}
                      className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 p-2"
                    >
                      <span className="text-slate-600">{g}</span>
                      {numInput(draftScoring.genderPoints[g] ?? 0, (v) =>
                        updateScoring((prev) => ({
                          ...prev,
                          genderPoints: { ...prev.genderPoints, [g]: v },
                        }))
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Custom Fields Scoring */}
          {draftForm.customFields.length > 0 && (
            <section
              className={`rounded-xl border border-slate-200 bg-white p-5 space-y-4 ${
                draftScoring.enabled ? '' : 'opacity-50 pointer-events-none'
              }`}
            >
              <div className="border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-[#0F294A]">কাস্টম ফিল্ডসমূহের স্কোর</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {draftForm.customFields.map((cf) => {
                  const isChoice =
                    cf.type === 'select' || cf.type === 'radio' || cf.type === 'yes_no';
                  const opts = cf.type === 'yes_no' ? ['হ্যাঁ', 'না'] : cf.options;
                  return (
                    <div key={cf.id} className="rounded-lg border border-slate-200 p-3.5 text-xs">
                      <p className="font-semibold text-slate-900 mb-2">{cf.label}</p>
                      {isChoice ? (
                        <div className="space-y-1.5">
                          {opts.map((opt) => (
                            <div key={opt} className="flex items-center justify-between">
                              <span className="text-slate-700">{opt}</span>
                              {numInput(
                                draftScoring.customFieldOptionPoints[cf.id]?.[opt] ?? 0,
                                (v) =>
                                  updateScoring((prev) => ({
                                    ...prev,
                                    customFieldOptionPoints: {
                                      ...prev.customFieldOptionPoints,
                                      [cf.id]: {
                                        ...(prev.customFieldOptionPoints[cf.id] || {}),
                                        [opt]: v,
                                      },
                                    },
                                  }))
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">ফিল্ডটি পূরণ করলে নম্বর:</span>
                          {numInput(draftScoring.customFieldFilledPoints[cf.id] ?? 0, (v) =>
                            updateScoring((prev) => ({
                              ...prev,
                              customFieldFilledPoints: {
                                ...prev.customFieldFilledPoints,
                                [cf.id]: v,
                              },
                            }))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Live Score Simulator */}
          <section className="rounded-xl border border-slate-200 bg-[#F2F6FA] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-[#0F294A]">
                  লাইভ স্কোর সিমুলেটর (নিয়ম যাচাই করুন)
                </h3>
                <p className="text-xs text-slate-600">
                  যেকোনো নমুনা তথ্য নির্বাচন করে দেখুন একজন আবেদনকারী কত স্কোর পাবেন
                </p>
              </div>
              <div className="rounded-lg bg-white border border-slate-200 px-4 py-2 text-right">
                <span className="block text-[11px] text-slate-500">হিসাবকৃত স্কোর</span>
                <span className="text-xl font-bold text-[#0F294A] tabular-nums">
                  {formatScoreBn(simulatedScore.total)} / {formatScoreBn(simulatedScore.maxPossible)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">শিক্ষাগত যোগ্যতা</label>
                <select
                  value={simEdu[0] || ''}
                  onChange={(e) => setSimEdu(e.target.value ? [e.target.value] : [])}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {QUALIFICATION_OPTIONS.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">কম্পিউটার/ল্যাপটপ</label>
                <select
                  value={simDevice}
                  onChange={(e) => setSimDevice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {DEVICE_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">কম্পিউটার অভিজ্ঞতা</label>
                <select
                  value={simExp}
                  onChange={(e) => setSimExp(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {EXPERIENCE_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">টাইপিং (বাংলা / ইংরেজি)</label>
                <div className="flex gap-2">
                  <select
                    value={simBnTyping}
                    onChange={(e) => setSimBnTyping(e.target.value as YesNoOption)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2"
                  >
                    <option value="হ্যাঁ">বাং: হ্যাঁ</option>
                    <option value="না">বাং: না</option>
                  </select>
                  <select
                    value={simEnTyping}
                    onChange={(e) => setSimEnTyping(e.target.value as YesNoOption)}
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2"
                  >
                    <option value="হ্যাঁ">ইং: হ্যাঁ</option>
                    <option value="না">ইং: না</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">নিয়মিত ব্যবহার</label>
                <select
                  value={simRegUse}
                  onChange={(e) => setSimRegUse(e.target.value as YesNoOption)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  <option value="হ্যাঁ">হ্যাঁ</option>
                  <option value="না">না</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">ইংরেজি টাইপিং গতি</label>
                <select
                  value={simSpeed}
                  onChange={(e) => setSimSpeed(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                >
                  {TYPING_SPEED_OPTIONS.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {simulatedScore.breakdown.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
                {simulatedScore.breakdown.map((b, i) => (
                  <span key={`${b.label}-${i}`} className="tabular-nums">
                    {b.value}: <strong className="text-[#0F294A]">+{formatScoreBn(b.points)}</strong>
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 4: LIVE PREVIEW ==================== */}
      {subTab === 'preview' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-600">
              শিক্ষার্থীরা নিবন্ধন ফরমটি যেভাবে দেখবে তার লাইভ প্রিভিউ (অসংরক্ষিত পরিবর্তনসহ)।
            </p>
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setPreviewWidth('desktop')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  previewWidth === 'desktop'
                    ? 'bg-white text-[#0F294A] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
                ডেস্কটপ
              </button>
              <button
                type="button"
                onClick={() => setPreviewWidth('mobile')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  previewWidth === 'mobile'
                    ? 'bg-white text-[#0F294A] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                মোবাইল
              </button>
            </div>
          </div>

          <div
            className={`mx-auto rounded-xl border border-slate-300 bg-[#F4F6F9] p-4 sm:p-6 transition-all ${
              previewWidth === 'mobile' ? 'max-w-[410px]' : 'w-full'
            }`}
          >
            <StudentRegistrationForm
              previewConfig={draftForm}
              onSuccess={() => {}}
            />
          </div>
        </div>
      )}

      {/* Custom Field Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleSaveCustomField}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#0F294A]">
                {customDraft.id ? 'কাস্টম ফিল্ড সম্পাদনা' : 'নতুন কাস্টম ফিল্ড যুক্ত করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  ফিল্ডের নাম / প্রশ্ন *
                </label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={customDraft.label}
                  onChange={(e) => setCustomDraft((p) => ({ ...p, label: e.target.value }))}
                  placeholder="যেমন: ব্রডব্যান্ড ইন্টারনেট সংযোগ আছে কি?"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">কোন সেকশনে থাকবে</label>
                <select
                  value={customDraft.section}
                  onChange={(e) =>
                    setCustomDraft((p) => ({ ...p, section: e.target.value as FormSectionId }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {draftForm.sectionOrder.map((secId) => (
                    <option key={secId} value={secId}>
                      {draftForm.sections[secId].title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">ফিল্ডের ধরন</label>
                <select
                  value={customDraft.type}
                  onChange={(e) =>
                    setCustomDraft((p) => ({ ...p, type: e.target.value as CustomFieldType }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  {(Object.keys(CUSTOM_TYPE_LABELS) as CustomFieldType[]).map((t) => (
                    <option key={t} value={t}>
                      {CUSTOM_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              {(customDraft.type === 'select' || customDraft.type === 'radio') && (
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    অপশনসমূহ (কমা বা নতুন লাইন দিয়ে আলাদা করুন) *
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={customDraft.optionsText}
                    onChange={(e) => setCustomDraft((p) => ({ ...p, optionsText: e.target.value }))}
                    placeholder="যেমন: ব্রডব্যান্ড, মোবাইল ডেটা, কোনোটিই নেই"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  প্লেসহোল্ডার (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={customDraft.placeholder}
                  onChange={(e) => setCustomDraft((p) => ({ ...p, placeholder: e.target.value }))}
                  placeholder="ইনপুট ঘরের নমুনা লেখা"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">প্রস্থ (২-কলামে)</label>
                <select
                  value={customDraft.colSpan}
                  onChange={(e) =>
                    setCustomDraft((p) => ({ ...p, colSpan: Number(e.target.value) === 2 ? 2 : 1 }))
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value={1}>অর্ধেক (১ কলাম)</option>
                  <option value={2}>পূর্ণ প্রস্থ (২ কলাম)</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  সহায়ক নির্দেশনা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={260}
                  value={customDraft.helpText}
                  onChange={(e) => setCustomDraft((p) => ({ ...p, helpText: e.target.value }))}
                  placeholder="ফিল্ডের নিচে ছোট সহায়ক বার্তা"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customDraft.required}
                    onChange={(e) => setCustomDraft((p) => ({ ...p, required: e.target.checked }))}
                    className="h-4 w-4 accent-[#B91C1C]"
                  />
                  এই ফিল্ডটি পূরণ করা বাধ্যতামূলক (Mandatory *) করুন
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCustomModalOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F294A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173B66]"
              >
                {customDraft.id ? 'হালনাগাদ করুন' : 'যুক্ত করুন'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={resetOpen}
        title="ডিফল্ট ফরম ও স্কোরিং রিসেট করুন"
        description="সকল ডিজাইন, ফিল্ডের দৃশ্যমানতা, কাস্টম ফিল্ড ও স্কোরিং নম্বর প্রাথমিক (Default) অবস্থায় ফিরিয়ে নিতে চান?"
        confirmLabel="ডিফল্ট রিসেট করুন"
        variant="danger"
        onConfirm={handleConfirmReset}
        onCancel={() => setResetOpen(false)}
      />
    </div>
  );
}
