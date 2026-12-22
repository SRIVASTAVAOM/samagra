/** Checks on staff details and staff CSV rows. No database is used. */
import { readStaffDate, readStaffDetails } from '../src/modules/admin/staff_details';
import { readStaffRow } from '../src/modules/admin/staff_import';

const base = { employee_code: 'E1', first_name: 'Asha' };

describe('staff upload rows', () => {
  test('only employee code and first name are required', () => {
    const r = readStaffRow(base);
    expect(r.errors).toEqual([]);
    expect(r.value).toMatchObject({ role: 'TEACHER', gender: 'MALE', department: 'Academics', designation: 'Teacher', joiningDate: null });
    expect(readStaffRow({ first_name: 'Asha' }).errors.join()).toMatch(/Employee code is missing/);
    expect(readStaffRow({ employee_code: 'E1' }).errors.join()).toMatch(/First name is missing/);
  });

  test('reads every field of a full row', () => {
    const r = readStaffRow({
      ...base, gender: 'f', date_of_birth: '15-08-1990', joining_date: '01/04/2022', phone: '9876500001',
      staff_type: 'Non-Teaching', category: 'General', marital_status: 'unmarried', experience_years: '6.5', address: '12, Gandhi Nagar',
      aadhaar_no: '9999 0000 1111', pan_no: 'abcde1234f', uan_no: '100000000001', esi_no: '1000000001',
      bank_account_no: '12345678901', bank_ifsc: 'sbin0001234', father_husband_name: 'Mahesh',
    });
    expect(r.errors).toEqual([]);
    expect(r.value).toMatchObject({
      gender: 'FEMALE', birthDate: '1990-08-15', joiningDate: '2022-04-01', emergencyPhone: '9876500001',
      department: null, designation: null, bankAccount: '12345678901', ifsc: 'SBIN0001234',
      details: {
        staff_type: 'NON_TEACHING', category: 'GEN', marital_status: 'SINGLE', experience_years: 6.5, address: '12, Gandhi Nagar',
        aadhaar_no: '999900001111', pan_no: 'ABCDE1234F', uan_no: '100000000001', esi_no: '1000000001', father_husband_name: 'Mahesh',
      },
    });
  });

  test.each(['SUPER_ADMIN', 'super admin', 'Management', 'STUDENT'])('role %s is refused', (role) => {
    expect(readStaffRow({ ...base, role }).errors.join()).toMatch(/cannot be created/);
  });

  test('an unknown role becomes TEACHER with a warning', () => {
    const r = readStaffRow({ ...base, role: 'CLERK' });
    expect(r.errors).toEqual([]);
    expect(r.value.role).toBe('TEACHER');
    expect(r.warnings).toHaveLength(1);
  });

  test.each(['aadhaar_no', 'bank_account_no', 'uan_no', 'phone'])('a number broken by Excel in %s is reported once', (key) => {
    const { errors } = readStaffRow({ ...base, [key]: '3.8185E+11' });
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/changed by Excel/);
  });

  test('wrong values are all reported', () => {
    const { errors } = readStaffRow({
      ...base, aadhaar_no: '45147069409', pan_no: 'X1', bank_ifsc: 'SBI', bank_account_no: '12AB', date_of_birth: '31-02-1990', gender: 'X', email: 'nope',
    });
    expect(errors).toHaveLength(7);
  });
});

describe('staff details', () => {
  test('only sent fields are changed; blank clears', () => {
    expect(readStaffDetails({ first_name: 'A' })).toEqual({});
    expect(readStaffDetails({ pan_no: '', address: ' Road ' })).toEqual({ pan_no: null, address: 'Road' });
    expect(() => readStaffDetails({ aadhaar_no: '123' })).toThrow('12 digits');
  });

  test.each([
    ['15-08-1990', '1990-08-15'], ['5/8/1990', '1990-08-05'], ['1990-08-15', '1990-08-15'], ['15-Aug-90', '1990-08-15'],
    ['1-Apr-22', '2022-04-01'], ['33100', '1990-08-15'], ['1990-08-15T00:00:00.000Z', '1990-08-15'], ['', null],
  ])('date %s', (input, want) => {
    expect(readStaffDate('Date', input)).toBe(want);
  });
});
