import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/academics/models/subject_model.dart';
import 'package:mobile/features/materials/bloc/materials_bloc.dart';
import 'package:mobile/features/materials/models/academic_material_model.dart';
import 'package:mobile/features/materials/presentation/study_materials_flow.dart';
import 'package:mobile/features/materials/repository/materials_repository.dart';

class _StudyMaterialsRepository implements MaterialsRepository {
  final List<AcademicMaterialModel> englishMaterials;
  final List<AcademicMaterialModel> mathematicsMaterials;

  _StudyMaterialsRepository({
    required this.englishMaterials,
    required this.mathematicsMaterials,
  });

  @override
  Future<List<AcademicMaterialModel>> getClassMaterials(
    String classId,
    String subjectId, {
    String? sectionId,
  }) async {
    if (subjectId == 'english') return englishMaterials;
    return mathematicsMaterials;
  }

  @override
  Future<PresignedDownloadResponse> getDownloadUrl(String materialId) async {
    return const PresignedDownloadResponse(
      downloadUrl: 'https://example.test/grammar.pdf',
      fileName: 'grammar.pdf',
      contentType: 'application/pdf',
      expiresInSeconds: 900,
    );
  }

  @override
  Future<PresignedUploadResponse> initiatePresignedUpload({
    required String classId,
    String? sectionId,
    required String subjectId,
    required String title,
    String? description,
    String? materialType,
    required String fileName,
    required int fileSizeBytes,
    required String contentType,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<void> uploadFileDirectly(
    String uploadUrl,
    List<int> fileBytes,
    String contentType, {
    void Function(int sent, int total)? onProgress,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<void> uploadFileDirectlyToS3(
    String uploadUrl,
    List<int> fileBytes,
    String contentType, {
    void Function(int sent, int total)? onProgress,
  }) {
    throw UnimplementedError();
  }

  @override
  Future<AcademicMaterialModel> verifyUpload(String materialId) {
    throw UnimplementedError();
  }
}

void main() {
  late MaterialsBloc materialsBloc;

  const grammarDocument = AcademicMaterialModel(
    id: 'material-english-grammar',
    schoolId: 'school-1',
    classId: 'class-1',
    sectionId: 'section-1',
    subjectId: 'english',
    uploadedByStaffId: 'teacher-1',
    teacherName: 'Ms. Kapoor',
    title: 'English Grammar Guide',
    s3FileKey: 'materials/english/grammar.pdf',
    fileName: 'grammar.pdf',
    fileSizeBytes: 131072,
    contentType: 'application/pdf',
    materialType: 'Grammar',
    isVerified: true,
    createdAt: '2026-08-04T10:00:00Z',
  );
  const generalDocument = AcademicMaterialModel(
    id: 'material-english-general',
    schoolId: 'school-1',
    classId: 'class-1',
    sectionId: 'section-1',
    subjectId: 'english',
    uploadedByStaffId: 'teacher-2',
    teacherName: 'Mr. Das',
    title: 'Term 1 Handout',
    s3FileKey: 'materials/english/handout.docx',
    fileName: 'handout.docx',
    fileSizeBytes: 65536,
    contentType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    materialType: 'Study Material',
    isVerified: true,
    createdAt: '2026-08-05T10:00:00Z',
  );
  const algebraDocument = AcademicMaterialModel(
    id: 'material-mathematics-algebra',
    schoolId: 'school-1',
    classId: 'class-1',
    sectionId: 'section-1',
    subjectId: 'mathematics',
    uploadedByStaffId: 'teacher-1',
    teacherName: 'Ms. Kapoor',
    title: 'Algebra Practice Sheet',
    s3FileKey: 'materials/mathematics/algebra.pdf',
    fileName: 'algebra.pdf',
    fileSizeBytes: 98304,
    contentType: 'application/pdf',
    materialType: 'Algebra',
    isVerified: true,
    createdAt: '2026-08-06T10:00:00Z',
  );

  const subjects = [
    SubjectModel(
      id: 'english',
      code: 'ENG',
      name: 'English',
      creditHours: 5,
      isActive: true,
    ),
    SubjectModel(
      id: 'mathematics',
      code: 'MATH',
      name: 'Mathematics',
      creditHours: 6,
      isActive: true,
    ),
  ];

  setUp(() {
    final repository = _StudyMaterialsRepository(
      englishMaterials: [grammarDocument, generalDocument],
      mathematicsMaterials: [algebraDocument],
    );
    materialsBloc = MaterialsBloc(repository);
  });

  tearDown(() async {
    await materialsBloc.close();
  });

  Widget createView() {
    return MaterialApp(
      home: BlocProvider<MaterialsBloc>.value(
        value: materialsBloc,
        child: const Scaffold(
          body: StudyMaterialsFlowView(
            classId: 'class-1',
            sectionId: 'section-1',
            subjects: subjects,
          ),
        ),
      ),
    );
  }

  Future<void> tapSubject(WidgetTester tester, String name) async {
    await tester.tap(find.text(name));
    await tester.pump();
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump();
    expect(materialsBloc.state, isA<MaterialsLoaded>());
  }

  testWidgets('opens actual subject documents through the existing download flow', (
    tester,
  ) async {
    await tester.pumpWidget(createView());
    expect(find.text('Select Subject'), findsOneWidget);

    await tapSubject(tester, 'English');
    expect(find.text('Topics'), findsOneWidget);
    expect(find.text('Grammar'), findsOneWidget);
    expect(find.text('Other Materials'), findsOneWidget);

    await tester.tap(find.text('Grammar'));
    await tester.pump();
    expect(find.text('Files'), findsOneWidget);
    expect(find.text('English Grammar Guide'), findsOneWidget);
    expect(find.text('grammar.pdf  ·  PDF'), findsOneWidget);
    expect(find.text('128.0 KB'), findsOneWidget);
    expect(find.text('Ms. Kapoor'), findsOneWidget);
    expect(find.text('4 Aug 2026'), findsOneWidget);

    await tester.tap(find.text('Open'));
    await tester.pump();
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pump();
    expect(find.text('Open / Copy PDF Link'), findsOneWidget);
  });

  testWidgets('back navigation returns through topic, subject, and selection screens', (
    tester,
  ) async {
    await tester.pumpWidget(createView());
    await tapSubject(tester, 'Mathematics');
    expect(find.text('Algebra'), findsOneWidget);
    expect(find.text('Mensuration'), findsOneWidget);
    expect(find.text('Grammar'), findsNothing);

    await tester.tap(find.byTooltip('Back'));
    await tester.pump();
    expect(find.text('Select Subject'), findsOneWidget);

    await tapSubject(tester, 'English');
    await tester.tap(find.text('Grammar'));
    await tester.pump();
    expect(find.text('Files'), findsOneWidget);

    await tester.tap(find.byTooltip('Back'));
    await tester.pump();
    expect(find.text('Topics'), findsOneWidget);

    await tester.tap(find.byTooltip('Back'));
    await tester.pump();
    expect(find.text('Select Subject'), findsOneWidget);
  });
}
