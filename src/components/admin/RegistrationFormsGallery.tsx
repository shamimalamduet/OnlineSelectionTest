import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FilePlus2,
  FileText,
  Link2,
  Pencil,
  Plus,
  Power,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILT_IN_FIELD_ORDER,
  cloneFormConfig,
  computeMaxPossibleScore,
  DEFAULT_REGISTRATION_FORM_CONFIG,
  DEFAULT_SCORING_CONFIG,
  FORM_THEME_PRESETS,
  formatScoreBn,
} from '../../lib/formConfig';
import { toBnDigits } from '../../lib/utils';
import type {
  Applicant,
  BuiltInFieldKey,
  FormThemePreset,
  RegistrationFormConfig,
  RegistrationFormRecord,
  RegistrationScoringConfig,
} from '../../types';
import { ConfirmDialog } from '../ConfirmDialog';

export type NewFormTemplate = 'blank' | 'standard' | 'clone_default';

export function buildBlankFormConfig(
  title: string,
  subtitle: string,
  themePreset: FormThemePreset
): RegistrationFormConfig {
  const cfg = cloneFormConfig(DEFAULT_REGISTRATION_FORM_CONFIG);
  cfg.design.formTitle = title;
  cfg.design.formSubtitle =
    subtitle || 'অনুগ্রহ করে প্রয়োজনীয় তথ্যগুলো সঠিকভাবে পূরণ করুন।';
  cfg.design.themePreset = themePreset;
  cfg.design.layoutStyle = 'single_page';
  cfg.design.columns = 1;
  cfg.design.headerStyle = 'banner';

  // Hide heavy sections in blank form so admin builds Google-Forms-style from minimal base
  cfg.sections.education.visible = false;
  cfg.sections.skills.visible = false;
  cfg.sections.commitment.visible = false;
  cfg.sections.additional.visible = true;
  cfg.sections.additional.title = 'ফরমের প্রশ্নাবলি';
  cfg.sections.additional.subtitle = 'নিচের প্রশ্নগুলোর উত্তর প্রদান করুন';

  const keepVisible = new Set<BuiltInFieldKey>([
    'fullName',
    'mobile',
    'email',
    'presentAddress',
  ]);
  BUILT_IN_FIELD_ORDER.forEach((k) => {
    const f = cfg.fields[k];
    if (f.locked) {
      f.visible = true;
      f.required = true;
    } else if (keepVisible.has(k)) {
      f.visible = true;
      f.required = k === 'email' ? false : false;
    } else {
      f.visible = false;
      f.required = false;
    }
  });
  cfg.customFields = [];
  return cfg;
}

interface RegistrationFormsGalleryProps {
  forms: RegistrationFormRecord[];
  scoringsById: Record<string, RegistrationScoringConfig>;
  fallbackDefaultScoring: RegistrationScoringConfig;
  applicants: Applicant[];
  busy: boolean;
  onEditForm: (form: RegistrationFormRecord) => void;
  onCreateForm: (params: {
    title: string;
    description: string;
    template: NewFormTemplate;
    themePreset: FormThemePreset;
    setAsDefault: boolean;
  }) => Promise<void>;
  onDuplicateForm: (form: RegistrationFormRecord) => Promise<void>;
  onToggleAccepting: (form: RegistrationFormRecord) => Promise<void>;
  onSetDefault: (form: RegistrationFormRecord) => Promise<void>;
  onDeleteForm: (form: RegistrationFormRecord) => Promise<void>;
  onCopyLink: (form: RegistrationFormRecord) => void;
}

export function RegistrationFormsGallery({
  forms,
  scoringsById,
  fallbackDefaultScoring,
  applicants,
  busy,
  onEditForm,
  onCreateForm,
  onDuplicateForm,
  onToggleAccepting,
  onSetDefault,
  onDeleteForm,
  onCopyLink,
}: RegistrationFormsGalleryProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTemplate, setNewTemplate] = useState<NewFormTemplate>('blank');
  const [newTheme, setNewTheme] = useState<FormThemePreset>('navy');
  const [newAsDefault, setNewAsDefault] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RegistrationFormRecord | null>(null);

  const responseCounts = useMemo(() => {
    const map = new Map<string, number>();
    const defaultForm = forms.find((f) => f.isDefault) || forms[0];
    applicants.forEach((a) => {
      const fid = a.formId || defaultForm?.id || 'default';
      map.set(fid, (map.get(fid) || 0) + 1);
    });
    return map;
  }, [applicants, forms]);

  const handleOpenCreate = (presetTemplate: NewFormTemplate) => {
    setNewTemplate(presetTemplate);
    setNewTitle('');
    setNewDesc('');
    setNewTheme('navy');
    setNewAsDefault(false);
    setCreateOpen(true);
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    await onCreateForm({
      title: title.slice(0, 180),
      description: newDesc.trim().slice(0, 500),
      template: newTemplate,
      themePreset: newTheme,
      setAsDefault: newAsDefault,
    });
    setCreateOpen(false);
  };

  const getFieldCounts = (cfg: RegistrationFormConfig) => {
    let visible = 0;
    BUILT_IN_FIELD_ORDER.forEach((k) => {
      const f = cfg.fields[k];
      const secVis = f.section === 'personal' || cfg.sections[f.section]?.visible;
      if (f.visible && secVis) visible += 1;
    });
    cfg.customFields.forEach((cf) => {
      const secVis = cf.section === 'personal' || cfg.sections[cf.section]?.visible;
      if (cf.visible && secVis) visible += 1;
    });
    return { visible, custom: cfg.customFields.length };
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F294A]">
            সকল নিবন্ধন ফরম (Google Forms স্টাইল)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            ব্যাচ, কোর্স বা ওয়ার্কশপ অনুযায়ী নতুন ফরম তৈরি করুন, ফিল্ড ও স্কোরিং সাজান এবং ডাইরেক্ট লিংক শেয়ার করুন।
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => handleOpenCreate('blank')}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F294A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#173B66] disabled:opacity-60 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          নতুন ফরম তৈরি করুন
        </button>
      </div>

      {/* Quick Start Templates (Google Forms style top shelf) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
        <div className="text-xs font-bold text-slate-700">নতুন ফরম শুরু করুন</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleOpenCreate('blank')}
            className="group text-left rounded-xl border border-dashed border-slate-300 bg-white p-4 hover:border-[#0F294A] hover:bg-slate-50/50 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-[#F2F6FA] text-[#0F294A] flex items-center justify-center mb-2.5 group-hover:bg-[#0F294A] group-hover:text-white transition-colors">
              <Plus className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold text-slate-900">খালি / সংক্ষিপ্ত ফরম</div>
            <p className="text-xs text-slate-500 mt-0.5">
              নাম ও মোবাইলসহ ন্যূনতম ফরম — ইচ্ছামতো কাস্টম প্রশ্ন যোগ করুন।
            </p>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleOpenCreate('standard')}
            className="group text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-[#0F294A] transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-[#15803D] flex items-center justify-center mb-2.5">
              <FileText className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold text-slate-900">পূর্ণাঙ্গ আইসিটি ভর্তি ফরম</div>
            <p className="text-xs text-slate-500 mt-0.5">
              ব্যক্তিগত, শিক্ষাগত, কম্পিউটার দক্ষতা ও অঙ্গীকারনামা টেমপ্লেট।
            </p>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleOpenCreate('clone_default')}
            className="group text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-[#0F294A] transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center mb-2.5">
              <Copy className="w-5 h-5" />
            </div>
            <div className="text-sm font-bold text-slate-900">মূল ফরমের হুবহু কপি</div>
            <p className="text-xs text-slate-500 mt-0.5">
              বর্তমান ডিফল্ট ফরমের ডিজাইন, ফিল্ড ও স্কোরিংসহ নতুন ব্যাচের ফরম।
            </p>
          </button>
        </div>
      </div>

      {/* Existing Forms Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-bold text-slate-800">
            তৈরিকৃত ফরমসমূহ ({toBnDigits(forms.length)}টি)
          </span>
          <span className="text-[11px] text-slate-500">
            নোট: ডুপ্লিকেট রোধে পোর্টালে একটি মোবাইল নম্বরে একটি আবেদন সংরক্ষিত হয়।
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {forms.map((form) => {
            const theme =
              FORM_THEME_PRESETS[form.config.design.themePreset] || FORM_THEME_PRESETS.navy;
            const counts = getFieldCounts(form.config);
            const respCount = responseCounts.get(form.id) || 0;
            const sc =
              scoringsById[form.id] ||
              (form.isDefault ? fallbackDefaultScoring : DEFAULT_SCORING_CONFIG);
            const maxScore = sc.enabled ? computeMaxPossibleScore(sc, form.config) : 0;

            return (
              <div
                key={form.id}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
              >
                {/* Thin top theme hairline like Google Forms */}
                <div className={`h-1.5 w-full ${theme.bannerBg}`} />

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                        {form.title}
                      </h3>
                      {form.isDefault && (
                        <span className="text-[11px] font-bold text-[#0F294A] shrink-0">
                          ★ ডিফল্ট
                        </span>
                      )}
                    </div>
                    {form.description && (
                      <p className="text-xs text-slate-500 line-clamp-2">{form.description}</p>
                    )}

                    {/* Clean unboxed metadata */}
                    <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 space-y-1 tabular-nums">
                      <div>
                        অবস্থা:{' '}
                        <strong
                          className={
                            form.acceptingResponses ? 'text-[#15803D]' : 'text-amber-700'
                          }
                        >
                          {form.acceptingResponses ? 'আবেদন চালু' : 'আবেদন বন্ধ'}
                        </strong>{' '}
                        · প্রাপ্ত আবেদন:{' '}
                        <strong className="text-slate-900">{toBnDigits(respCount)}</strong>
                      </div>
                      <div>
                        ফিল্ড: {toBnDigits(counts.visible)} (কাস্টম: {toBnDigits(counts.custom)}) ·{' '}
                        সর্বোচ্চ স্কোর:{' '}
                        <strong className="text-[#0F294A]">
                          {sc.enabled ? formatScoreBn(maxScore) : 'বন্ধ'}
                        </strong>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate">
                        ID: {form.id}
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEditForm(form)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F294A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#173B66] disabled:opacity-60"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        ডিজাইন ও এডিট
                      </button>
                      <button
                        type="button"
                        onClick={() => onCopyLink(form)}
                        title="ডাইরেক্ট লিংক কপি করুন"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        লিংক
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onToggleAccepting(form)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100"
                      >
                        <Power className="w-3 h-3" />
                        {form.acceptingResponses ? 'বন্ধ করুন' : 'চালু করুন'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onDuplicateForm(form)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-100"
                      >
                        <Copy className="w-3 h-3" />
                        কপি
                      </button>
                      {!form.isDefault && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onSetDefault(form)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[#0F294A] font-semibold hover:bg-slate-100"
                        >
                          <Star className="w-3 h-3" />
                          ডিফল্ট করুন
                        </button>
                      )}
                      {forms.length > 1 && !form.isDefault && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleteTarget(form)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[#B91C1C] hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Create New Form Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/60 p-4 flex items-center justify-center overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitCreate(e)}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 bg-[#0F294A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FilePlus2 className="w-5 h-5" />
                <h3 className="text-base font-bold">নতুন নিবন্ধন ফরম তৈরি করুন</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-white/80 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-sm">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  ফরমের শিরোনাম *
                </label>
                <input
                  type="text"
                  required
                  maxLength={180}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="যেমন: ব্যাচ-০২ গ্রাফিক ডিজাইন প্রশিক্ষণ নিবন্ধন ফরম"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:border-[#0F294A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  সংক্ষিপ্ত বিবরণ / নির্দেশনা (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="আবেদনকারীদের জন্য ফরমের উদ্দেশ্য বা সময়সীমা লিখুন..."
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  টেমপ্লেট বাছাই করুন
                </label>
                <div className="space-y-2 text-xs">
                  {(
                    [
                      [
                        'blank',
                        'খালি / সংক্ষিপ্ত ফরম (Blank)',
                        'শুধু নাম, মোবাইল, ই-মেইল ও ঠিকানা — বাকি প্রশ্ন নিজের মতো যোগ করুন',
                      ],
                      [
                        'standard',
                        'পূর্ণাঙ্গ আইসিটি প্রশিক্ষণ ফরম',
                        'সকল ব্যক্তিগত, শিক্ষাগত, দক্ষতা ও অঙ্গীকারনামা ফিল্ডসহ',
                      ],
                      [
                        'clone_default',
                        'বর্তমান মূল ফরমের কপি',
                        'বর্তমান ডিফল্ট ফরমের ডিজাইন, কাস্টম ফিল্ড ও স্কোরিংসহ',
                      ],
                    ] as const
                  ).map(([val, label, desc]) => (
                    <label
                      key={val}
                      className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${
                        newTemplate === val
                          ? 'border-[#0F294A] bg-slate-50'
                          : 'border-slate-200 hover:bg-slate-50/60'
                      }`}
                    >
                      <input
                        type="radio"
                        name="tpl"
                        checked={newTemplate === val}
                        onChange={() => setNewTemplate(val)}
                        className="mt-0.5 text-[#0F294A]"
                      />
                      <span>
                        <strong className="text-slate-900 block">{label}</strong>
                        <span className="text-slate-500">{desc}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">থিম রঙ</label>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(FORM_THEME_PRESETS) as FormThemePreset[]).map((key) => {
                    const p = FORM_THEME_PRESETS[key];
                    const active = newTheme === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setNewTheme(key)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                          active
                            ? 'border-slate-900 bg-slate-100 font-bold'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <span className={`w-3.5 h-3.5 rounded-full ${p.bannerBg}`} />
                        {p.name}
                        {active && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newAsDefault}
                  onChange={(e) => setNewAsDefault(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F294A]"
                />
                এই ফরমটিকে মূল পোর্টালের ডিফল্ট নিবন্ধন ফরম হিসেবে সেট করুন
              </label>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={busy || !newTitle.trim()}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#0F294A] rounded-lg hover:bg-[#173B66] disabled:opacity-60"
              >
                {busy ? 'তৈরি হচ্ছে...' : 'তৈরি করে এডিট করুন'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="নিবন্ধন ফরম মুছে ফেলুন"
        description={`আপনি কি নিশ্চিতভাবে "${deleteTarget?.title}" ফরমটি মুছে ফেলতে চান? এই ফরমের মাধ্যমে ইতিপূর্বে জমা হওয়া আবেদনকারীর তথ্য মুছে যাবে না।`}
        confirmLabel="মুছে ফেলুন"
        variant="danger"
        busy={busy}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await onDeleteForm(deleteTarget);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
