import {
  ALL_MODULE_KEYS,
  CORE_MODULE_KEYS,
  getDefaultEnabledModules,
  isModuleEnabled,
  normalizeEnabledModules,
  OPT_IN_MODULE_KEYS,
  resolveModuleForApiPath,
  validateEnabledModulesInput,
} from '../src/config/modules.registry';

describe('modules.registry', () => {
  test('getDefaultEnabledModules returns all module keys as true, except the opt-in ones', () => {
    const defaults = getDefaultEnabledModules();
    expect(Object.keys(defaults)).toHaveLength(ALL_MODULE_KEYS.length);
    for (const key of ALL_MODULE_KEYS) {
      expect(defaults[key]).toBe(!OPT_IN_MODULE_KEYS.has(key));
    }
  });

  test('NULL or undefined input defaults all modules to true (backward compatibility)', () => {
    expect(normalizeEnabledModules(null)).toEqual(getDefaultEnabledModules());
    expect(normalizeEnabledModules(undefined)).toEqual(getDefaultEnabledModules());
    expect(isModuleEnabled(null, 'fees')).toBe(true);
    expect(isModuleEnabled(undefined, 'front_desk')).toBe(true);
  });

  test('opt-in modules stay OFF until they are turned on, and never change the others', () => {
    for (const key of OPT_IN_MODULE_KEYS) {
      expect(isModuleEnabled(null, key)).toBe(false);
      expect(isModuleEnabled({}, key)).toBe(false);
      expect(normalizeEnabledModules({ fees: true })[key]).toBe(false);
      expect(normalizeEnabledModules({ [key]: true })[key]).toBe(true);
      expect(isModuleEnabled({ [key]: true }, key)).toBe(true);
    }
    expect(resolveModuleForApiPath('/api/v1/timetable-generation/plans')).toBe('timetable_generation');
    expect(resolveModuleForApiPath('/api/v1/exam-sitting/exams')).toBe('exam_sitting');
    expect(resolveModuleForApiPath('/api/v1/admin/timetable/grid')).toBe('timetable');
  });

  test('Core modules cannot be turned OFF via normalizeEnabledModules or isModuleEnabled', () => {
    const normalized = normalizeEnabledModules({
      dashboard: false,
      settings: false,
      students: false,
      staff: false,
      fees: false,
    });

    for (const coreKey of CORE_MODULE_KEYS) {
      expect(normalized[coreKey]).toBe(true);
      expect(isModuleEnabled({ [coreKey]: false }, coreKey)).toBe(true);
    }
    expect(normalized.fees).toBe(false);
    expect(isModuleEnabled({ fees: false }, 'fees')).toBe(false);
  });

  test('normalizeEnabledModules strips unknown keys and ignores non-boolean values', () => {
    const normalized = normalizeEnabledModules({
      unknown_mod: false,
      fees: 'false' as unknown,
      homework: false,
    });

    expect((normalized as Record<string, unknown>).unknown_mod).toBeUndefined();
    expect(normalized.fees).toBe(true);
    expect(normalized.homework).toBe(false);
  });

  test('validateEnabledModulesInput rejects unknown keys, invalid types, and core module disabling', () => {
    expect(validateEnabledModulesInput(null).valid).toBe(false);
    expect(validateEnabledModulesInput([]).valid).toBe(false);

    const unknownRes = validateEnabledModulesInput({ bogus_module: true });
    expect(unknownRes.valid).toBe(false);
    if (!unknownRes.valid) {
      expect(unknownRes.errors[0]).toMatch(/Unknown module key/);
    }

    const typeRes = validateEnabledModulesInput({ fees: 'yes' });
    expect(typeRes.valid).toBe(false);
    if (!typeRes.valid) {
      expect(typeRes.errors[0]).toMatch(/must be a boolean/);
    }

    const coreRes = validateEnabledModulesInput({ dashboard: false, fees: false });
    expect(coreRes.valid).toBe(false);
    if (!coreRes.valid) {
      expect(coreRes.errors[0]).toMatch(/Core module "dashboard" cannot be disabled/);
    }
  });

  test('validateEnabledModulesInput accepts valid partial/full toggle payloads', () => {
    const res = validateEnabledModulesInput({ fees: false, front_desk: false, homework: true });
    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.normalized.fees).toBe(false);
      expect(res.normalized.front_desk).toBe(false);
      expect(res.normalized.homework).toBe(true);
      expect(res.normalized.dashboard).toBe(true);
    }
  });

  test('resolveModuleForApiPath matches real routes including longest-prefix precedence and segment boundaries', () => {
    expect(resolveModuleForApiPath('/api/v1/fees')).toBe('fees');
    expect(resolveModuleForApiPath('/api/v1/fees?session=2026')).toBe('fees');
    expect(resolveModuleForApiPath('/api/v1/fees/collect')).toBe('fees');
    expect(resolveModuleForApiPath('/api/v1/fees/sessions')).toBe('settings');
    expect(resolveModuleForApiPath('/api/v1/fees/sessions?active=true')).toBe('settings');
    expect(resolveModuleForApiPath('/api/v1/fees/sessions/123')).toBe('settings');
    expect(resolveModuleForApiPath('/api/v1/fees/promotion')).toBe('students');
    expect(resolveModuleForApiPath('/api/v1/fees/promotion/run')).toBe('students');
    expect(resolveModuleForApiPath('/api/v1/documents/tc')).toBe('students');
    expect(resolveModuleForApiPath('/api/v1/documents/tc/generate')).toBe('students');
    expect(resolveModuleForApiPath('/api/v1/documents')).toBe('documents');
    expect(resolveModuleForApiPath('/api/v1/documents/templates')).toBe('documents');
    expect(resolveModuleForApiPath('/api/v1/enquiries?status=open')).toBe('front_desk');
    expect(resolveModuleForApiPath('/api/v1/academics/marks-entry')).toBe('academics');
    // Strict segment boundary: /api/v1/fees-extra must NOT match /api/v1/fees
    expect(resolveModuleForApiPath('/api/v1/fees-extra')).toBeNull();
    expect(resolveModuleForApiPath('/api/v1/documents-archive')).toBeNull();
    expect(resolveModuleForApiPath('/api/v1/unknown/route')).toBeNull();
  });
});
