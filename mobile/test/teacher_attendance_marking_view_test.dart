import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/network/dio_client.dart';
import 'package:mobile/features/academics/models/classmate_birthday_model.dart';
import 'package:mobile/features/academics/models/student_roster_item.dart';
import 'package:mobile/features/academics/models/subject_model.dart';
import 'package:mobile/features/academics/models/subject_teacher_item.dart';
import 'package:mobile/features/academics/models/teacher_allocation_model.dart';
import 'package:mobile/features/academics/repository/academics_repository.dart';
import 'package:mobile/features/attendance/bloc/attendance_bloc.dart';
import 'package:mobile/features/attendance/models/staff_attendance_record_model.dart';
import 'package:mobile/features/attendance/models/student_attendance_record_model.dart';
import 'package:mobile/features/attendance/presentation/teacher_attendance_marking_view.dart';
import 'package:mobile/features/attendance/repository/attendance_repository.dart';

class _RosterRepository implements AcademicsRepository {
  @override
  DioClient get dioClient => throw UnimplementedError();

  @override
  Future<List<StudentRosterItem>> getClassRoster(
    String classId,
    String sectionId,
  ) async => _students;

  @override
  Future<List<ClassmateBirthdayModel>> getClassmatesBirthdays() async => [];

  @override
  Future<TeacherAllocationsResponse> getTeacherAllocations() async =>
      const TeacherAllocationsResponse(allocations: []);

  @override
  Future<List<StudentRosterItem>> getMyTeacherRoster() async => _students;

  @override
  Future<List<SubjectModel>> getSubjects({String? classId}) async => [];

  @override
  Future<List<SubjectTeacherItem>> getSubjectTeachers() async => [];
}

class _AttendanceRepository implements AttendanceRepository {
  List<Map<String, dynamic>>? submittedRecords;
  String? submittedDate;

  @override
  DioClient get dioClient => throw UnimplementedError();

  @override
  Future<List<StudentAttendanceRecordModel>> getClassAttendance(
    String classId,
    String sectionId, {
    String? date,
  }) async => [];

  @override
  Future<List<StudentAttendanceRecordModel>>
  getStudentAttendanceHistory() async => [];

  @override
  Future<List<StaffAttendanceRecordModel>> getStaffAttendanceHistory() async =>
      [];

  @override
  Future<List<StaffAttendanceRecordModel>> getWingStaffAttendance(
    String wingId, {
    String? date,
  }) async => [];

  @override
  Future<List<StaffAttendanceRecordModel>>
  getManagementStaffAttendanceOverview({String? date, String? wingId}) async =>
      [];

  @override
  Future<void> markStudentAttendance({
    required String classId,
    required String sectionId,
    required String attendanceDate,
    required List<Map<String, dynamic>> records,
  }) async {
    submittedDate = attendanceDate;
    submittedRecords = records;
  }

  @override
  Future<void> markStaffAttendance({
    required String date,
    required List<Map<String, dynamic>> records,
  }) async {}
}

const _students = [
  StudentRosterItem(
    id: 'student-1',
    admissionNumber: 'ADM2026001',
    rollNumber: '101',
    firstName: 'Aarav',
    lastName: 'Sharma',
    gender: 'Male',
  ),
  StudentRosterItem(
    id: 'student-2',
    admissionNumber: 'ADM2026002',
    rollNumber: '102',
    firstName: 'Riya',
    lastName: 'Patel',
    gender: 'Female',
  ),
];

void main() {
  late _AttendanceRepository attendanceRepository;
  late AttendanceBloc attendanceBloc;

  setUp(() {
    attendanceRepository = _AttendanceRepository();
    attendanceBloc = AttendanceBloc(repository: attendanceRepository);
  });

  tearDown(() async {
    await attendanceBloc.close();
  });

  Future<void> mountView(WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 760);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);

    await tester.pumpWidget(
      RepositoryProvider<AcademicsRepository>.value(
        value: _RosterRepository(),
        child: BlocProvider<AttendanceBloc>.value(
          value: attendanceBloc,
          child: const MaterialApp(
            home: Scaffold(
              body: TeacherAttendanceMarkingView(
                classId: 'class-10',
                sectionId: 'section-a',
                className: 'Grade 10',
                sectionName: 'Section A',
              ),
            ),
          ),
        ),
      ),
    );
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 40)),
    );
    await tester.pump();
  }

  Future<void> pumpBlocWork(WidgetTester tester) async {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 40)),
    );
    await tester.pump();
  }

  String count(WidgetTester tester, String key) {
    return tester.widget<Text>(find.byKey(Key(key))).data!;
  }

  testWidgets(
    'updates per-student status and summary counts without overflow',
    (tester) async {
      await mountView(tester);

      expect(find.text('Aarav Sharma'), findsOneWidget);
      expect(find.text('Roll No: 101'), findsOneWidget);
      expect(find.text('Adm ID: ADM2026001'), findsOneWidget);
      expect(count(tester, 'attendance_total_count'), '2');
      expect(count(tester, 'attendance_present_count'), '2');
      expect(count(tester, 'attendance_absent_count'), '0');
      expect(tester.takeException(), isNull);

      for (final width in [390.0, 800.0, 1200.0]) {
        tester.view.physicalSize = Size(width, 900);
        await tester.pump();
        expect(tester.takeException(), isNull);
      }
      tester.view.physicalSize = const Size(320, 760);
      await tester.pump();

      await tester.tap(find.byKey(const Key('attendance_absent_student-1')));
      await tester.pump();
      expect(count(tester, 'attendance_present_count'), '1');
      expect(count(tester, 'attendance_absent_count'), '1');

      await tester.tap(find.byKey(const Key('attendance_present_student-1')));
      await tester.pump();
      expect(count(tester, 'attendance_present_count'), '2');
      expect(count(tester, 'attendance_absent_count'), '0');
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('Mark All Present and Clear both restore the default state', (
    tester,
  ) async {
    await mountView(tester);

    await tester.tap(find.byKey(const Key('attendance_absent_student-1')));
    await tester.tap(find.byKey(const Key('attendance_absent_student-2')));
    await tester.pump();
    expect(count(tester, 'attendance_present_count'), '0');
    expect(count(tester, 'attendance_absent_count'), '2');

    await tester.tap(find.byKey(const Key('mark_all_present')));
    await tester.pump();
    expect(count(tester, 'attendance_present_count'), '2');
    expect(count(tester, 'attendance_absent_count'), '0');

    await tester.tap(find.byKey(const Key('attendance_absent_student-1')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('clear_class_attendance')));
    await tester.pump();
    expect(count(tester, 'attendance_present_count'), '2');
    expect(count(tester, 'attendance_absent_count'), '0');
  });

  testWidgets('saves through the existing attendance repository integration', (
    tester,
  ) async {
    await mountView(tester);

    await tester.tap(find.byKey(const Key('attendance_absent_student-2')));
    await tester.pump();
    await tester.tap(find.byKey(const Key('save_class_attendance')));
    await pumpBlocWork(tester);

    expect(attendanceRepository.submittedRecords, [
      {'student_id': 'student-1', 'status': 'PRESENT', 'remarks': null},
      {'student_id': 'student-2', 'status': 'ABSENT', 'remarks': null},
    ]);
    expect(
      attendanceRepository.submittedDate,
      DateTime.now().toIso8601String().split('T')[0],
    );
  });

  testWidgets('date picker opens from the selected-date control', (
    tester,
  ) async {
    await mountView(tester);

    await tester.tap(find.byKey(const Key('attendance_date_picker')));
    await tester.pumpAndSettle();
    expect(find.text('Select date'), findsOneWidget);
  });
}
