'use client';

import React from 'react';
import {
  BookUser, Camera, CameraOff, Upload, RotateCcw, Save, Search, Phone, LogOut, CheckCircle2, AlertCircle, X, UserRound,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';

type VisitorType = 'PARENT' | 'OTHER';

type Visitor = {
  id: string;
  visitor_no: string;
  visitor_type: VisitorType;
  visitor_name: string;
  mobile: string;
  persons_count: number;
  purpose: string;
  whom_to_meet: string | null;
  student_name: string | null;
  student_class: string | null;
  vehicle_no: string | null;
  photo: string | null;
  check_in_at: string;
  check_out_at: string | null;
};

type ClassRow = { class_name: string; sections: string[] };
type StudentRow = {
  id: string;
  full_name: string | null;
  student_name?: string | null;
  admission_number: string | null;
  class_name: string | null;
  section_name: string | null;
  father_name: string | null;
  guardian_name?: string | null;
  mother_name: string | null;
  emergency_phone: string | null;
  phone: string | null;
};

const PURPOSES = [
  'Meet Student', 'Meet Teacher', 'Meet Principal', 'Admission Enquiry', 'Fee Payment', 'Pick Up Student',
  'Parent-Teacher Meeting', 'Delivery / Vendor', 'Official Visit', 'Interview', 'Other',
];
const ID_PROOFS = ['Aadhaar Card', 'Driving Licence', 'Voter ID', 'PAN Card', 'Passport', 'Other'];

/** Largest side of the stored photo, in pixels. Keeps each photo around 20–40 KB. */
const PHOTO_MAX_SIDE = 480;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const normalizeClass = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(?:class|grade|standard|std)+/, '');
const normalizeName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const timeOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '';

const emptyForm = () => ({
  visitor_type: 'PARENT' as VisitorType,
  visitor_name: '',
  mobile: '',
  persons_count: '1',
  address: '',
  purpose: 'Meet Student',
  whom_to_meet: '',
  student_name: '',
  student_class: '',
  id_proof_type: '',
  id_proof_no: '',
  vehicle_no: '',
  remarks: '',
});
type Form = ReturnType<typeof emptyForm>;

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (f.visitor_name.trim().length < 2) e.visitor_name = 'Enter visitor name';
  if (!/^[6-9]\d{9}$/.test(f.mobile.trim())) e.mobile = 'Enter a valid 10-digit mobile number';
  const n = Number(f.persons_count);
  if (!Number.isInteger(n) || n < 1 || n > 50) e.persons_count = 'Enter 1 to 50';
  if (!f.purpose) e.purpose = 'Select purpose of visit';
  if (f.visitor_type === 'PARENT' && f.student_name.trim().length < 2) e.student_name = 'Enter student name';
  return e;
}

/** Draws any image source onto a canvas no larger than PHOTO_MAX_SIDE and returns a JPEG data URL. */
function toJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

const inputCls = (err?: string) =>
  `w-full h-10 px-3 rounded-lg border bg-white text-sm text-slate-900 outline-none transition
   focus:ring-2 focus:ring-[#0060e0]/20 focus:border-[#0060e0] ${err ? 'border-red-400' : 'border-slate-200'}`;

function Field({ label, required, error, children }: { label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-600 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
      {error && <span className="block mt-1 text-xs text-red-600">{error}</span>}
    </label>
  );
}

/**
 * Optional visitor photo. Uses a webcam (or the phone's camera) when one is available and allowed;
 * otherwise a photo can be uploaded, or the entry is simply saved without one.
 */
function PhotoCapture({ photo, onChange }: { photo: string | null; onChange: (p: string | null) => void }) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [live, setLive] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [starting, setStarting] = React.useState(false);
  const [notice, setNotice] = React.useState('');

  const stop = React.useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setLive(false);
    setReady(false);
  }, []);

  const start = React.useCallback(async () => {
    setNotice('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setNotice('Camera is not supported on this device. Upload a photo or save without one.');
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      streamRef.current = stream;
      setLive(true);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      setNotice(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Camera permission is blocked. Upload a photo or save without one.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No camera found. Upload a photo or save without one.'
            : 'Camera could not be started. Upload a photo or save without one.',
      );
    } finally {
      setStarting(false);
    }
  }, []);

  // Open the camera by itself only when permission was already given, so no prompt appears unasked.
  React.useEffect(() => {
    let cancelled = false;
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    perms?.query({ name: 'camera' as PermissionName })
      .then(r => { if (!cancelled && r.state === 'granted' && !photo) void start(); })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => stop, [stop]);

  // Attach the stream once the <video> element is on screen.
  React.useEffect(() => {
    const v = videoRef.current;
    if (live && v && streamRef.current && v.srcObject !== streamRef.current) {
      v.srcObject = streamRef.current;
      void v.play().catch(() => undefined);
    }
  }, [live]);

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    onChange(toJpeg(v, v.videoWidth, v.videoHeight));
    stop();
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setNotice('Please choose an image file.'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { onChange(toJpeg(img, img.naturalWidth, img.naturalHeight)); URL.revokeObjectURL(url); stop(); setNotice(''); };
    img.onerror = () => { setNotice('This image could not be read.'); URL.revokeObjectURL(url); };
    img.src = url;
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-bold text-[#0f1d3a]">Visitor photo</h3>
        <span className="text-[11px] font-semibold text-slate-400">Optional</span>
      </div>

      <div className="aspect-[4/3] w-full rounded-lg bg-slate-100 overflow-hidden flex items-center justify-center">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Visitor" className="w-full h-full object-cover" />
        ) : live ? (
          <video ref={videoRef} playsInline muted onLoadedData={() => setReady(true)} className="w-full h-full object-cover -scale-x-100" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-slate-400">
            <UserRound className="w-12 h-12" />
            <span className="text-xs">No photo</span>
          </div>
        )}
      </div>

      {notice && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2">
          <CameraOff className="w-3.5 h-3.5 mt-px shrink-0" />{notice}
        </p>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2">
        {photo ? (
          <>
            <button type="button" onClick={() => { onChange(null); void start(); }}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Retake
            </button>
            <button type="button" onClick={() => onChange(null)}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-200 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer">
              <X className="w-3.5 h-3.5" /> Remove
            </button>
          </>
        ) : live ? (
          <>
            <button type="button" onClick={capture} disabled={!ready}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer">
              <Camera className="w-3.5 h-3.5" /> {ready ? 'Capture' : 'Starting…'}
            </button>
            <button type="button" onClick={stop}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <CameraOff className="w-3.5 h-3.5" /> Close camera
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => void start()} disabled={starting}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer">
              <Camera className="w-3.5 h-3.5" /> {starting ? 'Opening…' : 'Open camera'}
            </button>
            <button type="button" onClick={() => fileRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Upload photo
            </button>
          </>
        )}
      </div>
      {/* On phones this opens the camera directly; on computers it opens the file picker. */}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFile} />
    </div>
  );
}

export default function AddVisitorPage() {
  const [form, setForm] = React.useState<Form>(emptyForm);
  const [classes, setClasses] = React.useState<ClassRow[]>([]);
  const [classesLoading, setClassesLoading] = React.useState(true);
  const [classesError, setClassesError] = React.useState('');
  const [studentResults, setStudentResults] = React.useState<StudentRow[]>([]);
  const [studentSearchOpen, setStudentSearchOpen] = React.useState(false);
  const [studentSearchBusy, setStudentSearchBusy] = React.useState(false);
  const [studentSearchError, setStudentSearchError] = React.useState('');
  const selectedStudentRef = React.useRef<{ visitorName: string; mobile: string } | null>(null);
  const [photo, setPhoto] = React.useState<string | null>(null);
  const [photoKey, setPhotoKey] = React.useState(0);
  const [errors, setErrors] = React.useState<Partial<Record<keyof Form, string>>>({});
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [visitors, setVisitors] = React.useState<Visitor[]>([]);
  const [date, setDate] = React.useState(today);
  const [insideOnly, setInsideOnly] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [listError, setListError] = React.useState('');
  const [preview, setPreview] = React.useState<Visitor | null>(null);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm(f => ({ ...f, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
  };

  const load = React.useCallback(async (d: string, inside: boolean, q: string) => {
    setLoading(true);
    setListError('');
    try {
      const params = new URLSearchParams({ date: d });
      if (inside) params.set('inside', '1');
      if (q.trim()) params.set('search', q.trim());
      setVisitors(await apiRequest<Visitor[]>(`/visitors?${params}`));
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not load visitors');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => { void load(date, insideOnly, search); }, search ? 350 : 0);
    return () => clearTimeout(t);
  }, [date, insideOnly, search, load]);

  React.useEffect(() => {
    let active = true;
    void apiRequest<ClassRow[]>('/admissions/classes')
      .then(rows => { if (active) setClasses(rows); })
      .catch(err => { if (active) setClassesError(err instanceof Error ? err.message : 'Could not load classes'); })
      .finally(() => { if (active) setClassesLoading(false); });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    const query = form.visitor_type === 'PARENT' && studentSearchOpen ? form.student_name.trim() : '';
    if (query.length < 2) return;

    let active = true;
    const terms = query.split(/\s+/).map(normalizeName).filter(Boolean);
    const timer = setTimeout(() => {
      setStudentSearchBusy(true);
      setStudentSearchError('');
      void apiRequest<StudentRow[]>(`/admin/students?search=${encodeURIComponent(query.split(/\s+/)[0])}`)
        .then(rows => {
          if (!active) return;
          setStudentResults(rows.filter(student => {
            const name = normalizeName(student.full_name ?? student.student_name ?? '');
            return name && terms.every(term => name.includes(term));
          }).slice(0, 8));
        })
        .catch(err => {
          if (active) setStudentSearchError(err instanceof Error ? err.message : 'Could not search students');
        })
        .finally(() => { if (active) setStudentSearchBusy(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [form.student_name, form.visitor_type, studentSearchOpen]);

  const changeStudentName = (value: string) => {
    const selected = selectedStudentRef.current;
    selectedStudentRef.current = null;
    setForm(current => ({
      ...current,
      student_name: value,
      ...(value.trim() !== current.student_name.trim() ? { student_class: '' } : {}),
      ...(selected?.visitorName && current.visitor_name === selected.visitorName ? { visitor_name: '' } : {}),
      ...(selected?.mobile && current.mobile === selected.mobile ? { mobile: '' } : {}),
    }));
    setErrors(current => ({ ...current, student_name: undefined }));
    setStudentResults([]);
    setStudentSearchError('');
    setStudentSearchBusy(false);
    setStudentSearchOpen(true);
  };

  const pickStudent = (student: StudentRow) => {
    const studentName = (student.full_name ?? student.student_name ?? '').trim();
    const schoolClass = classes.find(c => normalizeClass(c.class_name) === normalizeClass(student.class_name ?? ''));
    const section = schoolClass?.sections.find(s => normalizeName(s) === normalizeName(student.section_name ?? ''));
    const studentClass = schoolClass
      ? section ? `${schoolClass.class_name} - ${section}` : schoolClass.class_name
      : '';
    const fatherName = (student.father_name ?? student.guardian_name ?? '').trim();
    const availableMobile = [student.emergency_phone, student.phone]
      .map(value => value?.trim() ?? '')
      .find(value => /^[6-9]\d{9}$/.test(value)) ?? '';
    const autoVisitorName = !form.visitor_name.trim() && fatherName ? fatherName : '';
    const autoMobile = !form.mobile.trim() && /^[6-9]\d{9}$/.test(availableMobile) ? availableMobile : '';

    selectedStudentRef.current = { visitorName: autoVisitorName, mobile: autoMobile };
    setForm(current => ({
      ...current,
      student_name: studentName,
      student_class: studentClass,
      ...(current.visitor_name.trim() || !fatherName ? {} : { visitor_name: fatherName }),
      ...(current.mobile.trim() || !availableMobile ? {} : { mobile: availableMobile }),
    }));
    setErrors(current => ({ ...current, student_name: undefined }));
    setStudentSearchOpen(false);
    setStudentResults([]);
    setStudentSearchError('');
    setStudentSearchBusy(false);
  };

  const resetForm = () => {
    setForm(emptyForm());
    selectedStudentRef.current = null;
    setStudentResults([]);
    setStudentSearchOpen(false);
    setStudentSearchError('');
    setPhoto(null);
    setPhotoKey(k => k + 1);
    setErrors({});
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length) {
      setMessage({ type: 'err', text: 'Please correct the highlighted fields.' });
      return;
    }
    setSaving(true);
    try {
      const saved = await apiRequest<Visitor>('/visitors', {
        method: 'POST',
        body: JSON.stringify({ ...form, persons_count: Number(form.persons_count), mobile: form.mobile.trim(), photo }),
      });
      setMessage({ type: 'ok', text: `Visitor checked in — No. ${saved.visitor_no}${photo ? '' : ' (without photo)'}` });
      resetForm();
      if (date === today()) void load(date, insideOnly, search);
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Could not save the visitor. Please try again.' });
    } finally {
      setSaving(false);
    }
  };

  const checkOut = async (v: Visitor) => {
    try {
      const updated = await apiRequest<Visitor>(`/visitors/${v.id}/checkout`, { method: 'PATCH' });
      setVisitors(list => (insideOnly ? list.filter(i => i.id !== v.id) : list.map(i => (i.id === v.id ? updated : i))));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not check out the visitor');
    }
  };

  const isParent = form.visitor_type === 'PARENT';
  const insideCount = visitors.filter(v => !v.check_out_at).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-[#eaf4ff] text-[#0060e0] flex items-center justify-center">
          <BookUser className="w-5 h-5" />
        </span>
        <h1 className="text-xl font-bold text-[#0f1d3a]">Add Visitor</h1>
      </div>

      <form onSubmit={submit} noValidate className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-5">
          <div>
            <span className="block text-xs font-semibold text-slate-600 mb-1.5">Visitor type <span className="text-red-500">*</span></span>
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              {([['PARENT', 'Parent / Guardian'], ['OTHER', 'Other Visitor']] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={form.visitor_type === value}
                  onClick={() => {
                    set('visitor_type', value);
                    set('purpose', value === 'PARENT' ? 'Meet Student' : 'Other');
                    setStudentSearchOpen(false);
                    setStudentResults([]);
                    setStudentSearchBusy(false);
                  }}
                  className={`h-8 px-4 rounded-md text-sm font-semibold transition cursor-pointer ${form.visitor_type === value ? 'bg-white text-[#0f1d3a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Visitor name" required error={errors.visitor_name}>
              <input className={inputCls(errors.visitor_name)} value={form.visitor_name} onChange={e => set('visitor_name', e.target.value)} maxLength={120} />
            </Field>
            <Field label="Mobile no." required error={errors.mobile}>
              <input inputMode="numeric" maxLength={10} placeholder="10 digit" className={inputCls(errors.mobile)} value={form.mobile}
                onChange={e => set('mobile', e.target.value.replace(/\D/g, ''))} />
            </Field>

            {isParent && (
              <>
                <div className="block">
                  <label htmlFor="visitor-student-name" className="block text-xs font-semibold text-slate-600 mb-1">
                    Student name <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input id="visitor-student-name" className={inputCls(errors.student_name)} value={form.student_name}
                      onChange={e => changeStudentName(e.target.value)}
                      onFocus={() => {
                        setStudentSearchOpen(true);
                        setStudentResults([]);
                        setStudentSearchError('');
                        setStudentSearchBusy(false);
                      }}
                      onBlur={() => setTimeout(() => {
                        setStudentSearchOpen(false);
                        setStudentResults([]);
                        setStudentSearchBusy(false);
                      }, 150)}
                      maxLength={120} autoComplete="off" aria-autocomplete="list" />
                    {studentSearchOpen && form.student_name.trim().length >= 2 && (
                      <div className="absolute z-30 mt-1 w-full rounded-lg bg-white shadow-lg ring-1 ring-slate-200 max-h-72 overflow-y-auto">
                        {studentSearchBusy ? (
                          <div className="px-3 py-2.5 text-sm text-slate-400">Searching students…</div>
                        ) : studentSearchError ? (
                          <div className="px-3 py-2.5 text-sm text-red-600">{studentSearchError}</div>
                        ) : studentResults.length === 0 ? (
                          <div className="px-3 py-2.5 text-sm text-slate-400">No matching students. You can enter the name manually.                          </div>
                        ) : studentResults.map(student => (
                          <button key={student.id} type="button"
                            onMouseDown={event => event.preventDefault()} onClick={() => pickStudent(student)}
                            className="w-full px-3 py-2.5 text-left hover:bg-slate-50 cursor-pointer">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-sm font-medium text-slate-900">{student.full_name ?? student.student_name}</span>
                              <span className="text-xs text-slate-500">{student.admission_number || 'No admission no.'}</span>
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {[student.class_name, student.section_name].filter(Boolean).join(' · ') || 'Class not set'}
                              {' · '}Father: {student.father_name ?? student.guardian_name ?? '—'}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {errors.student_name && <span className="block mt-1 text-xs text-red-600">{errors.student_name}</span>}
                </div>
                <Field label="Student class">
                  <select className={inputCls()} value={form.student_class} onChange={e => set('student_class', e.target.value)}>
                    <option value="">{classesLoading ? 'Loading classes…' : 'Select class'}</option>
                    {classes.map(c => (
                      <React.Fragment key={c.class_name}>
                        <option value={c.class_name}>{c.class_name}</option>
                        {c.sections.map(section => (
                          <option key={`${c.class_name}-${section}`} value={`${c.class_name} - ${section}`}>
                            {c.class_name} - {section}
                          </option>
                        ))}
                      </React.Fragment>
                    ))}
                  </select>
                  {classesError && <span className="block mt-1 text-xs text-red-600">{classesError}</span>}
                </Field>
              </>
            )}

            <Field label="Purpose of visit" required error={errors.purpose}>
              <select className={inputCls(errors.purpose)} value={form.purpose} onChange={e => set('purpose', e.target.value)}>
                {PURPOSES.map(p => <option key={p}>{p}</option>)}
              </select>
            </Field>
            <Field label="Whom to meet">
              <input className={inputCls()} value={form.whom_to_meet} onChange={e => set('whom_to_meet', e.target.value)} maxLength={120} placeholder="Teacher / staff name" />
            </Field>
            <Field label="No. of persons" required error={errors.persons_count}>
              <input type="number" min={1} max={50} className={inputCls(errors.persons_count)} value={form.persons_count} onChange={e => set('persons_count', e.target.value)} />
            </Field>
            <Field label="Vehicle no.">
              <input className={`${inputCls()} uppercase`} value={form.vehicle_no} onChange={e => set('vehicle_no', e.target.value)} maxLength={20} />
            </Field>
            <Field label="ID proof">
              <select className={inputCls()} value={form.id_proof_type} onChange={e => set('id_proof_type', e.target.value)}>
                <option value="">None</option>
                {ID_PROOFS.map(p => <option key={p}>{p}</option>)}
              </select>
            </Field>
            <Field label="ID proof no.">
              <input className={inputCls()} value={form.id_proof_no} onChange={e => set('id_proof_no', e.target.value)} maxLength={40} disabled={!form.id_proof_type} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Address">
                <input className={inputCls()} value={form.address} onChange={e => set('address', e.target.value)} maxLength={300} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Remarks">
                <textarea rows={2} className={`${inputCls()} h-auto py-2`} value={form.remarks} onChange={e => set('remarks', e.target.value)} maxLength={1000} />
              </Field>
            </div>
          </div>

          {message && (
            <div className={`flex items-center gap-2 rounded-lg px-4 py-3 text-sm ${message.type === 'ok' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
              {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {message.text}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={saving}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-[#0060e0] hover:bg-[#004fba] disabled:opacity-60 text-white text-sm font-semibold transition cursor-pointer">
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Check In Visitor'}
            </button>
            <button type="button" onClick={() => { resetForm(); setMessage(null); }}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition cursor-pointer">
              <RotateCcw className="w-4 h-4" /> Reset
            </button>
          </div>
        </div>

        <div>
          <PhotoCapture key={photoKey} photo={photo} onChange={setPhoto} />
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-[#0f1d3a] mr-auto">
            Visitor book <span className="ml-1 text-xs font-semibold text-slate-400">{visitors.length} visits · {insideCount} inside</span>
          </h2>
          <input type="date" max={today()} value={date} onChange={e => setDate(e.target.value || today())}
            className="h-9 px-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" aria-label="Visit date" />
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-[#0060e0]" checked={insideOnly} onChange={e => setInsideOnly(e.target.checked)} />
            Inside campus only
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, mobile or visitor no."
              className="h-9 w-64 pl-9 pr-3 rounded-lg border border-slate-200 text-sm outline-none focus:border-[#0060e0]" />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Photo</th>
                <th className="px-4 py-2.5">Visitor No.</th>
                <th className="px-4 py-2.5">Visitor</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Purpose / Meeting</th>
                <th className="px-4 py-2.5">In</th>
                <th className="px-4 py-2.5">Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : listError ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-red-600">{listError}</td></tr>
              ) : visitors.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No visitors for this day.</td></tr>
              ) : visitors.map(v => (
                <tr key={v.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    {v.photo ? (
                      <button type="button" onClick={() => setPreview(v)} className="block cursor-zoom-in" aria-label={`View photo of ${v.visitor_name}`}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={v.photo} alt="" className="w-10 h-10 rounded-full object-cover ring-1 ring-slate-200" />
                      </button>
                    ) : (
                      <span className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center"><UserRound className="w-5 h-5" /></span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-[#0060e0] whitespace-nowrap">{v.visitor_no}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{v.visitor_name}{v.persons_count > 1 && <span className="ml-1 text-xs text-slate-400">+{v.persons_count - 1}</span>}</div>
                    <a href={`tel:${v.mobile}`} className="inline-flex items-center gap-1 text-xs text-[#0060e0] hover:underline"><Phone className="w-3 h-3" />{v.mobile}</a>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${v.visitor_type === 'PARENT' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                      {v.visitor_type === 'PARENT' ? 'Parent' : 'Other'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="text-slate-900">{v.purpose}</div>
                    <div className="text-xs text-slate-500">
                      {[v.student_name && `${v.student_name}${v.student_class ? ` (${v.student_class})` : ''}`, v.whom_to_meet].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-slate-600">{timeOf(v.check_in_at)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {v.check_out_at ? (
                      <span className="text-slate-600">{timeOf(v.check_out_at)}</span>
                    ) : (
                      <button type="button" onClick={() => void checkOut(v)}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100 text-xs font-semibold cursor-pointer">
                        <LogOut className="w-3 h-3" /> Check out
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {preview?.photo && (
        <div role="dialog" aria-label="Visitor photo" onClick={() => setPreview(null)}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl p-3 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.photo} alt={preview.visitor_name} className="w-full rounded-lg" />
            <div className="mt-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">{preview.visitor_name} · {preview.visitor_no}</span>
              <button type="button" onClick={() => setPreview(null)} className="p-1.5 rounded-md hover:bg-slate-100 cursor-pointer" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
