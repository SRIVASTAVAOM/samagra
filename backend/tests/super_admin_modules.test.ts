import request from 'supertest';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import app from '../src/app';
import { pool } from '../src/config/db.config';
import { feePool } from '../src/modules/fees/fee.lib';
import { env } from '../src/config/env.config';
import { ALL_MODULE_KEYS, getDefaultEnabledModules } from '../src/config/modules.registry';

const RUN = crypto.randomBytes(3).toString('hex').toLowerCase();
const createdSchoolIds: string[] = [];
const createdUserIds: string[] = [];
let superAdminToken = '';
let legacySchoolId = '';

const authHeader = () => ({ Authorization: `Bearer ${superAdminToken}` });

beforeAll(async () => {
  const saIdentifier = `sa_mod_${RUN}`;
  const saRes = await pool.query(
    `INSERT INTO users (school_id, identifier, email, password_hash, is_active)
     VALUES (NULL, $1, $2, 'x', TRUE)
     RETURNING id`,
    [saIdentifier, `${saIdentifier}@samagra.test`]
  );
  const saUserId = saRes.rows[0].id;
  createdUserIds.push(saUserId);

  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ($1, (SELECT id FROM roles WHERE name = 'SUPER_ADMIN'))
     ON CONFLICT DO NOTHING`,
    [saUserId]
  );

  superAdminToken = jwt.sign(
    {
      userId: saUserId,
      schoolId: null,
      identifier: saIdentifier,
      email: `${saIdentifier}@samagra.test`,
      roles: ['SUPER_ADMIN'],
      profileId: null,
      wingId: null,
      classId: null,
      sectionId: null,
    },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );

  // Create a legacy school with enabled_modules = NULL
  const legacyRes = await pool.query(
    `INSERT INTO schools (name, code, status, enabled_modules)
     VALUES ($1, $2, 'ACTIVE', NULL)
     RETURNING id`,
    [`Legacy School ${RUN}`, `LEG${RUN.toUpperCase()}`]
  );
  legacySchoolId = legacyRes.rows[0].id;
  createdSchoolIds.push(legacySchoolId);
});

afterAll(async () => {
  if (createdSchoolIds.length > 0) {
    await pool.query('DELETE FROM schools WHERE id = ANY($1::uuid[])', [createdSchoolIds]);
  }
  if (createdUserIds.length > 0) {
    await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdUserIds]);
  }
  await feePool.end();
  await pool.end();
});

describe('Super Admin school enabledModules APIs', () => {
  test('GET /api/v1/super-admin/modules returns canonical registry metadata and defaults', async () => {
    const res = await request(app)
      .get('/api/v1/super-admin/modules')
      .set(authHeader());

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data.modules)).toBe(true);
    expect(res.body.data.modules).toHaveLength(ALL_MODULE_KEYS.length);
    expect(res.body.data.defaults).toEqual(getDefaultEnabledModules());
    const dashboardMod = res.body.data.modules.find((m: any) => m.key === 'dashboard');
    expect(dashboardMod).toMatchObject({ key: 'dashboard', isCore: true });
  });

  test('Reading an existing school with enabled_modules = NULL returns all modules true', async () => {
    const listRes = await request(app)
      .get('/api/v1/super-admin/schools')
      .set(authHeader());
    expect(listRes.status).toBe(200);
    const found = listRes.body.data.find((s: any) => s.id === legacySchoolId);
    expect(found).toBeDefined();
    expect(found.enabledModules).toEqual(getDefaultEnabledModules());

    const detailRes = await request(app)
      .get(`/api/v1/super-admin/schools/${legacySchoolId}`)
      .set(authHeader());
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.enabledModules).toEqual(getDefaultEnabledModules());
  });

  test('POST /api/v1/super-admin/schools rejects unknown keys and core-module disable attempts with 400', async () => {
    const unknownRes = await request(app)
      .post('/api/v1/super-admin/schools')
      .set(authHeader())
      .send({
        name: `Bad Key School ${RUN}`,
        code: `BK${RUN.toUpperCase()}`,
        adminName: 'Admin One',
        adminEmail: `badkey_${RUN}@samagra.test`,
        enabledModules: { unknown_mod: false },
      });
    expect(unknownRes.status).toBe(400);
    expect(unknownRes.body.success).toBe(false);

    const coreRes = await request(app)
      .post('/api/v1/super-admin/schools')
      .set(authHeader())
      .send({
        name: `Core Off School ${RUN}`,
        code: `CO${RUN.toUpperCase()}`,
        adminName: 'Admin Two',
        adminEmail: `coreoff_${RUN}@samagra.test`,
        enabledModules: { dashboard: false, students: false },
      });
    expect(coreRes.status).toBe(400);
    expect(coreRes.body.success).toBe(false);
  });

  test('POST /schools with custom enabledModules persists and PATCH /schools/:id/config toggles without disturbing others', async () => {
    const onboardRes = await request(app)
      .post('/api/v1/super-admin/schools')
      .set(authHeader())
      .send({
        name: `Modular School ${RUN}`,
        code: `MOD${RUN.toUpperCase()}`,
        adminName: 'Modular Admin',
        adminEmail: `modular_${RUN}@samagra.test`,
        enabledModules: {
          transport: false,
          attendance: false,
        },
      });

    expect(onboardRes.status).toBe(201);
    const school = onboardRes.body.data.school;
    createdSchoolIds.push(school.id);

    expect(school.enabledModules.transport).toBe(false);
    expect(school.enabledModules.attendance).toBe(false);
    expect(school.enabledModules.fees).toBe(true);
    expect(school.enabledModules.dashboard).toBe(true);

    // Seed a menu_config.features entry to verify PATCH preserves menu_config
    await request(app)
      .patch(`/api/v1/super-admin/schools/${school.id}/config`)
      .set(authHeader())
      .send({ features: { sibling_discount: false } })
      .expect(200);

    // Toggle attendance back ON without disturbing transport=false or menu_config.features
    const patchOnRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${school.id}/config`)
      .set(authHeader())
      .send({ enabledModules: { attendance: true } });

    expect(patchOnRes.status).toBe(200);
    expect(patchOnRes.body.data.enabledModules.attendance).toBe(true);
    expect(patchOnRes.body.data.enabledModules.transport).toBe(false);
    expect(patchOnRes.body.data.menu_config.features.sibling_discount).toBe(false);

    // Toggle homework OFF via PATCH and reject core disable attempt
    const badPatchRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${school.id}/config`)
      .set(authHeader())
      .send({ enabledModules: { settings: false } });
    expect(badPatchRes.status).toBe(400);

    const patchOffRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${school.id}/config`)
      .set(authHeader())
      .send({ enabledModules: { homework: false } });
    expect(patchOffRes.status).toBe(200);
    expect(patchOffRes.body.data.enabledModules.homework).toBe(false);
    expect(patchOffRes.body.data.enabledModules.transport).toBe(false);
    expect(patchOffRes.body.data.enabledModules.attendance).toBe(true);
  });

  test('GET /schools returns branding_config & menu_config and PATCH /config preserves logoUrl/campusImageUrl and relative paths', async () => {
    const sampleLogoDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const sampleCampusDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

    const onboardRes = await request(app)
      .post('/api/v1/super-admin/schools')
      .set(authHeader())
      .send({
        name: `Brand School ${RUN}`,
        code: `BRD${RUN.toUpperCase()}`,
        adminName: 'Brand Admin',
        adminEmail: `brand_${RUN}@samagra.test`,
        logoUrl: sampleLogoDataUrl,
        branding_config: {
          campusImageUrl: sampleCampusDataUrl,
        },
      });

    expect(onboardRes.status).toBe(201);
    const school = onboardRes.body.data.school;
    createdSchoolIds.push(school.id);
    expect(school.branding_config.logoUrl).toBe(sampleLogoDataUrl);
    expect(school.branding_config.campusImageUrl).toBe(sampleCampusDataUrl);
    expect(school.branding_config.heroImageUrl).toBe(sampleCampusDataUrl);

    // Update with root-relative asset path for logoUrl and data URL for campusImageUrl
    const patchRes = await request(app)
      .patch(`/api/v1/super-admin/schools/${school.id}/config`)
      .set(authHeader())
      .send({
        branding: {
          logoUrl: '/logo-icon.png',
          campusImageUrl: sampleCampusDataUrl,
        },
        features: { sibling_discount: false },
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.branding_config.logoUrl).toBe('/logo-icon.png');
    expect(patchRes.body.data.branding_config.campusImageUrl).toBe(sampleCampusDataUrl);

    // Verify GET /schools includes branding_config & menu_config
    const listRes = await request(app)
      .get('/api/v1/super-admin/schools')
      .set(authHeader());
    expect(listRes.status).toBe(200);
    const listed = listRes.body.data.find((s: any) => s.id === school.id);
    expect(listed).toBeDefined();
    expect(listed.branding_config).toBeDefined();
    expect(listed.branding_config.logoUrl).toBe('/logo-icon.png');
    expect(listed.branding_config.campusImageUrl).toBe(sampleCampusDataUrl);
    expect(listed.menu_config).toBeDefined();
    expect(listed.menu_config.features.sibling_discount).toBe(false);
  });
});
