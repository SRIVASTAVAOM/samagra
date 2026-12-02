import 'package:equatable/equatable.dart';

class RosterSubject extends Equatable {
  final String id;
  final String name;
  final String code;

  const RosterSubject({
    required this.id,
    required this.name,
    required this.code,
  });

  factory RosterSubject.fromJson(Map<String, dynamic> json) {
    return RosterSubject(
      id: json['id'] as String? ?? json['subject_id'] as String? ?? '',
      name: json['name'] as String? ?? json['subject_name'] as String? ?? '',
      code: json['code'] as String? ?? json['subject_code'] as String? ?? '',
    );
  }

  @override
  List<Object?> get props => [id, name, code];
}

class StudentRosterItem extends Equatable {
  final String id;
  final String admissionNumber;
  final String? rollNumber;
  final String firstName;
  final String lastName;
  final String gender;
  final String? emergencyPhone;
  final String? bloodGroup;
  final String? medicalNotes;
  final String? classId;
  final String? sectionId;
  final String? className;
  final String? sectionName;
  final String? avatarUrl;
  final List<String> subjectIds;
  final List<RosterSubject> subjects;

  const StudentRosterItem({
    required this.id,
    required this.admissionNumber,
    this.rollNumber,
    required this.firstName,
    required this.lastName,
    required this.gender,
    this.emergencyPhone,
    this.bloodGroup,
    this.medicalNotes,
    this.classId,
    this.sectionId,
    this.className,
    this.sectionName,
    this.avatarUrl,
    this.subjectIds = const [],
    this.subjects = const [],
  });

  String get fullName => '$firstName $lastName'.trim();
  String get classSectionLabel {
    final parts = [className, sectionName]
        .whereType<String>()
        .where((e) => e.isNotEmpty)
        .toList();
    return parts.isEmpty
        ? ''
        : parts.join(' ');
  }

  factory StudentRosterItem.fromJson(Map<String, dynamic> json) {
    final rawSubjects = json['subjects'] as List<dynamic>? ?? const [];
    final rawSubjectIds = json['subject_ids'] as List<dynamic>? ??
        json['subjectIds'] as List<dynamic>? ??
        const [];
    return StudentRosterItem(
      id: json['id'] as String? ?? '',
      admissionNumber: json['admission_number'] as String? ?? '',
      rollNumber: json['roll_number'] as String?,
      firstName: json['first_name'] as String? ?? '',
      lastName: json['last_name'] as String? ?? '',
      gender: json['gender'] as String? ?? '',
      emergencyPhone: json['emergency_phone'] as String?,
      bloodGroup: json['blood_group'] as String?,
      medicalNotes: json['medical_notes'] as String?,
      classId: json['class_id'] as String?,
      sectionId: json['section_id'] as String?,
      className: json['class_name'] as String?,
      sectionName: json['section_name'] as String?,
      avatarUrl: json['avatar_url'] as String?,
      subjectIds: rawSubjectIds.map((e) => e.toString()).toList(),
      subjects: rawSubjects
          .whereType<Map>()
          .map((e) => RosterSubject.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }

  @override
  List<Object?> get props => [
        id,
        admissionNumber,
        rollNumber,
        firstName,
        lastName,
        gender,
        emergencyPhone,
        bloodGroup,
        medicalNotes,
        classId,
        sectionId,
        className,
        sectionName,
        avatarUrl,
        subjectIds,
        subjects,
      ];

}
