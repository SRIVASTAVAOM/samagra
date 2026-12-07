import bcrypt from 'bcrypt';
import { pool } from '../config/db.config';

const accountSpecs = [
  {
    identifier: 'iomsrivastava_4',
    displayName: 'iomsrivastava_4',
    passwordEnv: 'SUPER_ADMIN_IOMSRIVASTAVA_4_PASSWORD',
  },
  {
    identifier: 'rohit_kr',
    displayName: 'Rohit Kr',
    passwordEnv: 'SUPER_ADMIN_ROHIT_KR_PASSWORD',
  },
  {
    identifier: 'vivek_kr',
    displayName: 'Vivek Kr',
    passwordEnv: 'SUPER_ADMIN_VIVEK_KR_PASSWORD',
  },
] as const;

function getPassword(envName: string): string {
  const password = process.env[envName];
  if (!password) {
    throw new Error(`Missing required environment variable: ${envName}`);
  }
  if (password !== password.trim()) {
    throw new Error(`${envName} must not contain leading or trailing whitespace`);
  }
  if ([...password].length < 6) {
    throw new Error(`${envName} must contain at least 6 characters`);
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error(`${envName} exceeds the supported bcrypt password length`);
  }
  return password;
}

export async function setupPlatformSuperAdmins(): Promise<void> {
  const accounts = await Promise.all(
    accountSpecs.map(async (account) => ({
      ...account,
      passwordHash: await bcrypt.hash(getPassword(account.passwordEnv), 12),
    }))
  );
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const schoolResult = await client.query(
      'SELECT id FROM schools ORDER BY created_at ASC LIMIT 1'
    );
    if (schoolResult.rows.length === 0) {
      throw new Error('No school exists to associate with the required user record');
    }

    const roleResult = await client.query(
      `INSERT INTO roles (name) VALUES ('SUPER_ADMIN')
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
    const superAdminRoleId = roleResult.rows[0].id;

    await client.query(
      `UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE LOWER(identifier) = 'superadmin'`
    );
    await client.query(
      `DELETE FROM user_roles
       WHERE user_id IN (SELECT id FROM users WHERE LOWER(identifier) = 'superadmin')`
    );

    for (const account of accounts) {
      const userResult = await client.query(
        `INSERT INTO users (school_id, identifier, display_name, password_hash, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (identifier) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           password_hash = EXCLUDED.password_hash,
           is_active = TRUE,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id`,
        [schoolResult.rows[0].id, account.identifier, account.displayName, account.passwordHash]
      );
      await client.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [userResult.rows[0].id, superAdminRoleId]
      );
    }

    await client.query('COMMIT');
    console.log('Configured the three platform Super Admin accounts; passwords were not printed.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  setupPlatformSuperAdmins()
    .then(() => pool.end())
    .catch((error: unknown) => {
      console.error(
        '[Platform Super Admin setup failed]',
        error instanceof Error ? error.message : 'Unexpected error'
      );
      void pool.end().finally(() => {
        process.exitCode = 1;
      });
    });
}
