import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/document_picker_bottom_sheet.dart';
import '../../../core/widgets/user_avatar.dart';
import '../bloc/profile_bloc.dart';
import '../bloc/profile_event.dart';
import '../bloc/profile_state.dart';
import '../models/student_profile_model.dart';
import '../../auth/presentation/change_password_dialog.dart';
import '../../auth/repositories/auth_repository.dart';

class _StudentProfileRow {
  const _StudentProfileRow({
    required this.icon,
    required this.iconColor,
    required this.iconBackground,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final Color iconColor;
  final Color iconBackground;
  final String label;
  final String value;
}

class StudentProfileView extends StatelessWidget {
  const StudentProfileView({super.key});

  String _formatDate(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return 'Not Provided';
    final datePart = trimmed.split('T').first;
    final parsed = DateTime.tryParse(datePart);
    if (parsed == null) return datePart;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${parsed.day.toString().padLeft(2, '0')} ${months[parsed.month - 1]} ${parsed.year}';
  }

  Future<void> _handlePhotoPick(
    BuildContext context,
    StudentProfileModel profile,
  ) async {
    if (!profile.canUploadPhoto) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'One-time profile photo upload is already used. Ask your School Admin to allow a photo re-upload.',
          ),
          backgroundColor: AppColors.primaryText,
          duration: Duration(seconds: 4),
        ),
      );
      return;
    }

    final doc = await DocumentPickerBottomSheet.show(
      context,
      title: 'Upload Profile Photo',
      subtitle: profile.canReuploadPhoto
          ? 'Admin approved re-upload. Choose a photo from gallery or camera.'
          : 'Students can upload/change their profile photo once.',
      categoryPrefix: 'student_photo',
    );

    if (doc != null &&
        doc.bytes != null &&
        doc.bytes!.isNotEmpty &&
        context.mounted) {
      context.read<ProfileBloc>().add(
        UploadStudentPhotoEvent(bytes: doc.bytes!, fileName: doc.name),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<ProfileBloc, ProfileState>(
      listener: (context, state) {
        if (state is ProfileUpdateSuccess) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: AppColors.primaryText,
              duration: const Duration(seconds: 3),
            ),
          );
        } else if (state is ProfileError) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: AppColors.error,
              duration: const Duration(seconds: 4),
            ),
          );
        }
      },
      builder: (context, state) {
        if (state is ProfileLoading || state is ProfileUpdating) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(32.0),
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
          );
        }

        if (state is ProfileError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24.0),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    Icons.error_outline,
                    size: 36,
                    color: AppColors.error,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    state.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.secondaryText,
                    ),
                  ),
                  const SizedBox(height: 16),
                  OutlinedButton(
                    onPressed: () {
                      context.read<ProfileBloc>().add(
                        LoadStudentProfileEvent(),
                      );
                    },
                    style: OutlinedButton.styleFrom(
                      side: const BorderSide(color: AppColors.border),
                    ),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is StudentProfileLoaded) {
          return _buildProfileContent(context, state.profile);
        }

        return const SizedBox.shrink();
      },
    );
  }

  Widget _buildProfileContent(BuildContext context, StudentProfileModel p) {
    final extraRows = <_StudentProfileRow>[];
    final extra = p.extraData ?? {};
    const extraLabels = <String, String>{
      'house': 'House',
      'stream': 'Stream',
      'session': 'Academic Session',
      'fee_cat': 'Fee Category',
      'adm_category': 'Admission Category',
      'lang': 'Medium / Language',
      'fat_mobile': "Father's Mobile",
      'mot_mobile': "Mother's Mobile",
      'guard_relation': 'Guardian Relation',
    };
    const extraIcons = <String, IconData>{
      'house': Icons.home_outlined,
      'stream': Icons.menu_book_outlined,
      'session': Icons.calendar_month_outlined,
      'fee_cat': Icons.payments_outlined,
      'adm_category': Icons.how_to_reg_outlined,
      'lang': Icons.language_outlined,
      'fat_mobile': Icons.call_outlined,
      'mot_mobile': Icons.call_outlined,
      'guard_relation': Icons.people_outline,
    };
    for (final entry in extraLabels.entries) {
      final raw = extra[entry.key]?.toString().trim() ?? '';
      if (raw.isNotEmpty) {
        final index = extraRows.length;
        extraRows.add(
          _StudentProfileRow(
            icon: extraIcons[entry.key]!,
            iconColor: _profileIconColors[index % _profileIconColors.length],
            iconBackground:
                _profileIconBackgrounds[index % _profileIconBackgrounds.length],
            label: entry.value,
            value: raw,
          ),
        );
      }
    }

    final schoolRows = <_StudentProfileRow>[
      _profileRow(
        icon: Icons.school_outlined,
        color: const Color(0xFF0E9F6E),
        background: const Color(0xFFEBFAF2),
        label: 'School Name',
        value: (p.schoolName != null && p.schoolName!.trim().isNotEmpty)
            ? p.schoolName!.trim()
            : 'Not Provided',
      ),
      if (p.schoolPhone != null && p.schoolPhone!.trim().isNotEmpty)
        _profileRow(
          icon: Icons.call_outlined,
          color: const Color(0xFF0875E8),
          background: const Color(0xFFEDF5FF),
          label: 'Helpline / Phone',
          value: p.schoolPhone!.trim(),
        ),
      if (p.schoolEmail != null && p.schoolEmail!.trim().isNotEmpty)
        _profileRow(
          icon: Icons.mail_outline,
          color: const Color(0xFF805AD5),
          background: const Color(0xFFF3EEFF),
          label: 'Contact Email',
          value: p.schoolEmail!.trim(),
        ),
      if (p.schoolAddress != null && p.schoolAddress!.trim().isNotEmpty)
        _profileRow(
          icon: Icons.location_on_outlined,
          color: const Color(0xFF0E9F6E),
          background: const Color(0xFFEBFAF2),
          label: 'Campus Address',
          value: p.schoolAddress!.trim(),
        ),
    ];

    return RefreshIndicator(
      onRefresh: () async {
        context.read<ProfileBloc>().add(LoadStudentProfileEvent());
        await Future.delayed(const Duration(milliseconds: 250));
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 16),
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFF071A3D), Color(0xFF06458D)],
                begin: Alignment.centerLeft,
                end: Alignment.centerRight,
              ),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF0B4B91)),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x1807193A),
                  blurRadius: 12,
                  offset: Offset(0, 4),
                ),
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Stack(
                      children: [
                        UserAvatar(
                          name: p.fullName.isNotEmpty
                              ? p.fullName
                              : p.admissionNumber,
                          avatarUrl: p.avatarUrl,
                          radius: 26,
                          fontSize: 21,
                          enablePreview: true,
                          previewSubtitle: [
                            if (p.className != null &&
                                p.className!.trim().isNotEmpty)
                              (p.sectionName != null &&
                                      p.sectionName!.trim().isNotEmpty)
                                  ? '${p.className!.trim()} - ${p.sectionName!.trim()}'
                                  : p.className!.trim(),
                            if (p.rollNumber != null &&
                                p.rollNumber!.trim().isNotEmpty)
                              'Roll ${p.rollNumber!.trim()}',
                          ].join(' • '),
                        ),
                        Positioned(
                          right: 0,
                          bottom: 0,
                          child: GestureDetector(
                            onTap: () => _handlePhotoPick(context, p),
                            child: Container(
                              padding: const EdgeInsets.all(4),
                              decoration: BoxDecoration(
                                color: p.canUploadPhoto
                                    ? const Color(0xFF0875E8)
                                    : const Color(0xFF64748B),
                                shape: BoxShape.circle,
                                border: Border.all(
                                  color: Colors.white,
                                  width: 1.5,
                                ),
                              ),
                              child: Icon(
                                p.canUploadPhoto
                                    ? Icons.camera_alt
                                    : Icons.lock,
                                size: 11,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            p.fullName.isNotEmpty
                                ? p.fullName
                                : p.admissionNumber,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                              color: Colors.white,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              const Icon(
                                Icons.badge_outlined,
                                size: 14,
                                color: Color(0xFFBFDBFE),
                              ),
                              const SizedBox(width: 5),
                              Expanded(
                                child: Text(
                                  'Adm: ${p.admissionNumber} • Roll: ${(p.rollNumber != null && p.rollNumber!.trim().isNotEmpty) ? p.rollNumber : "N/A"}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFFDBEAFE),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          if (p.className != null &&
                              p.className!.trim().isNotEmpty) ...[
                            const SizedBox(height: 3),
                            Row(
                              children: [
                                const Icon(
                                  Icons.school_outlined,
                                  size: 14,
                                  color: Color(0xFFBFDBFE),
                                ),
                                const SizedBox(width: 5),
                                Expanded(
                                  child: Text(
                                    p.sectionName != null &&
                                            p.sectionName!.trim().isNotEmpty
                                        ? 'Class: ${p.className} - ${p.sectionName}'
                                        : 'Class: ${p.className}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 11,
                                      color: Color(0xFFDBEAFE),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.scaffoldBackground,
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    children: [
                      Icon(
                        p.canUploadPhoto
                            ? Icons.add_a_photo_outlined
                            : Icons.verified_user_outlined,
                        size: 16,
                        color: p.canUploadPhoto
                            ? AppColors.primaryAccent
                            : AppColors.secondaryText,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          p.canReuploadPhoto
                              ? 'Admin approved photo re-upload'
                              : (p.canUploadPhoto
                                    ? 'One-time student profile photo upload available'
                                    : 'One-time photo uploaded • Contact Admin to re-allow'),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w500,
                            color: p.canUploadPhoto
                                ? AppColors.primaryText
                                : AppColors.secondaryText,
                          ),
                        ),
                      ),
                      if (p.canUploadPhoto)
                        TextButton(
                          onPressed: () => _handlePhotoPick(context, p),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          child: Text(
                            (p.avatarUrl != null && p.avatarUrl!.isNotEmpty)
                                ? 'Change Photo'
                                : 'Upload Photo',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          _buildSectionCard(
            title: 'Institutional & Admission Records',
            icon: Icons.badge_outlined,
            iconColor: const Color(0xFF0875E8),
            iconBackground: const Color(0xFFEDF5FF),
            rows: [
              _profileRow(
                icon: Icons.calendar_month_outlined,
                color: const Color(0xFF0875E8),
                background: const Color(0xFFEDF5FF),
                label: 'Date of Birth',
                value: _formatDate(p.dateOfBirth),
              ),
              _profileRow(
                icon: Icons.wc_outlined,
                color: const Color(0xFF805AD5),
                background: const Color(0xFFF3EEFF),
                label: 'Gender',
                value: p.gender.isNotEmpty ? p.gender : 'Not Provided',
              ),
              _profileRow(
                icon: Icons.event_outlined,
                color: const Color(0xFF0E9F6E),
                background: const Color(0xFFEBFAF2),
                label: 'Admission Date',
                value: _formatDate(p.admissionDate),
              ),
              if (p.phone != null && p.phone!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.call_outlined,
                  color: const Color(0xFF0875E8),
                  background: const Color(0xFFEDF5FF),
                  label: 'Primary Phone',
                  value: p.phone!.trim(),
                ),
              if (p.email != null && p.email!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.mail_outline,
                  color: const Color(0xFF805AD5),
                  background: const Color(0xFFF3EEFF),
                  label: 'Email',
                  value: p.email!.trim(),
                ),
              if (p.fatherName != null && p.fatherName!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.person_outline,
                  color: const Color(0xFF0875E8),
                  background: const Color(0xFFEDF5FF),
                  label: "Father's Name",
                  value: p.fatherName!.trim(),
                ),
              if (p.motherName != null && p.motherName!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.person_outline,
                  color: const Color(0xFFE84767),
                  background: const Color(0xFFFFEFF2),
                  label: "Mother's Name",
                  value: p.motherName!.trim(),
                ),
              if (p.guardianName != null && p.guardianName!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.people_outline,
                  color: const Color(0xFF805AD5),
                  background: const Color(0xFFF3EEFF),
                  label: "Guardian's Name",
                  value: p.guardianName!.trim(),
                ),
              if (p.address != null && p.address!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.location_on_outlined,
                  color: const Color(0xFF0E9F6E),
                  background: const Color(0xFFEBFAF2),
                  label: 'Address',
                  value: p.address!.trim(),
                ),
              if (p.caste != null && p.caste!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.category_outlined,
                  color: const Color(0xFFE89B21),
                  background: const Color(0xFFFFF6E5),
                  label: 'Category / Caste',
                  value: p.caste!.trim(),
                ),
              if (p.religion != null && p.religion!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.auto_awesome_outlined,
                  color: const Color(0xFFE84767),
                  background: const Color(0xFFFFEFF2),
                  label: 'Religion',
                  value: p.religion!.trim(),
                ),
              if (p.nationality != null && p.nationality!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.public_outlined,
                  color: const Color(0xFF0E9F6E),
                  background: const Color(0xFFEBFAF2),
                  label: 'Nationality',
                  value: p.nationality!.trim(),
                ),
              if (p.studentAadhar != null && p.studentAadhar!.trim().isNotEmpty)
                _profileRow(
                  icon: Icons.fingerprint_outlined,
                  color: const Color(0xFF805AD5),
                  background: const Color(0xFFF3EEFF),
                  label: 'Student Aadhar',
                  value: p.studentAadhar!.trim(),
                ),
            ],
          ),
          const SizedBox(height: 12),

          if (extraRows.isNotEmpty) ...[
            _buildSectionCard(
              title: 'Additional Enrollment Details',
              icon: Icons.school_outlined,
              iconColor: const Color(0xFF0E9F6E),
              iconBackground: const Color(0xFFEBFAF2),
              rows: extraRows,
            ),
            const SizedBox(height: 12),
          ],

          _buildSectionCard(
            title: 'Emergency & Health Details',
            icon: Icons.health_and_safety_outlined,
            iconColor: const Color(0xFFE84767),
            iconBackground: const Color(0xFFFFEFF2),
            trailing: TextButton.icon(
              style: TextButton.styleFrom(
                foregroundColor: const Color(0xFF0875E8),
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 4),
                minimumSize: const Size(0, 36),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              icon: const Icon(Icons.edit_outlined, size: 15),
              label: const Text(
                'Edit',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
              ),
              onPressed: () => _showEditDialog(context, p),
            ),
            rows: [
              _profileRow(
                icon: Icons.call_outlined,
                color: const Color(0xFF0875E8),
                background: const Color(0xFFEDF5FF),
                label: 'Emergency Phone',
                value:
                    (p.emergencyPhone != null &&
                        p.emergencyPhone!.trim().isNotEmpty)
                    ? p.emergencyPhone!.trim()
                    : 'Not Provided',
              ),
              _profileRow(
                icon: Icons.bloodtype_outlined,
                color: const Color(0xFFE84767),
                background: const Color(0xFFFFEFF2),
                label: 'Blood Group',
                value: (p.bloodGroup != null && p.bloodGroup!.trim().isNotEmpty)
                    ? p.bloodGroup!.trim()
                    : 'Not Provided',
              ),
              _profileRow(
                icon: Icons.monitor_heart_outlined,
                color: const Color(0xFF0E9F6E),
                background: const Color(0xFFEBFAF2),
                label: 'Medical Notes',
                value:
                    (p.medicalNotes != null &&
                        p.medicalNotes!.trim().isNotEmpty)
                    ? p.medicalNotes!.trim()
                    : 'None recorded',
              ),
              _profileRow(
                icon: Icons.description_outlined,
                color: const Color(0xFF805AD5),
                background: const Color(0xFFF3EEFF),
                label: 'Medical / ID Document',
                value: (p.documentUrl != null && p.documentUrl!.isNotEmpty)
                    ? 'Document Uploaded'
                    : 'None Attached',
              ),
            ],
          ),
          const SizedBox(height: 12),

          _buildSectionCard(
            title: 'School Contact & Institutional Details',
            icon: Icons.account_balance_outlined,
            iconColor: const Color(0xFF805AD5),
            iconBackground: const Color(0xFFF3EEFF),
            rows: schoolRows,
          ),
          const SizedBox(height: 12),

          _buildCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _buildCardHeading(
                  title: 'Account Security',
                  icon: Icons.shield_outlined,
                  iconColor: const Color(0xFF805AD5),
                  iconBackground: const Color(0xFFF3EEFF),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Change your password anytime to protect your personal account.',
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.4,
                    color: AppColors.secondaryText,
                  ),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () {
                      final authRepo = context.read<AuthRepository>();
                      ChangePasswordDialog.show(context, authRepo);
                    },
                    icon: const Icon(Icons.key, size: 16),
                    label: const Text(
                      'Change Password',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  static const _profileIconColors = [
    Color(0xFF0875E8),
    Color(0xFF805AD5),
    Color(0xFF0E9F6E),
    Color(0xFFE84767),
  ];

  static const _profileIconBackgrounds = [
    Color(0xFFEDF5FF),
    Color(0xFFF3EEFF),
    Color(0xFFEBFAF2),
    Color(0xFFFFEFF2),
  ];

  _StudentProfileRow _profileRow({
    required IconData icon,
    required Color color,
    required Color background,
    required String label,
    required String value,
  }) {
    return _StudentProfileRow(
      icon: icon,
      iconColor: color,
      iconBackground: background,
      label: label,
      value: value,
    );
  }

  Widget _buildSectionCard({
    required String title,
    required IconData icon,
    required Color iconColor,
    required Color iconBackground,
    required List<_StudentProfileRow> rows,
    Widget? trailing,
  }) {
    return _buildCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _buildCardHeading(
            title: title,
            icon: icon,
            iconColor: iconColor,
            iconBackground: iconBackground,
            trailing: trailing,
          ),
          const SizedBox(height: 6),
          for (var index = 0; index < rows.length; index++)
            _buildInfoRow(rows[index], isLast: index == rows.length - 1),
        ],
      ),
    );
  }

  Widget _buildCard({required Widget child}) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE7EDF5)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080D2445),
            blurRadius: 10,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: child,
    );
  }

  Widget _buildCardHeading({
    required String title,
    required IconData icon,
    required Color iconColor,
    required Color iconBackground,
    Widget? trailing,
  }) {
    return Row(
      children: [
        Container(
          width: 28,
          height: 28,
          decoration: BoxDecoration(
            color: iconBackground,
            borderRadius: BorderRadius.circular(8),
          ),
          alignment: Alignment.center,
          child: Icon(icon, size: 15, color: iconColor),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: AppColors.primaryText,
            ),
          ),
        ),
        ?trailing,
      ],
    );
  }

  Widget _buildInfoRow(_StudentProfileRow row, {bool isLast = false}) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(
            children: [
              Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                  color: row.iconBackground,
                  borderRadius: BorderRadius.circular(8),
                ),
                alignment: Alignment.center,
                child: Icon(row.icon, size: 15, color: row.iconColor),
              ),
              const SizedBox(width: 9),
              Expanded(
                flex: 5,
                child: Text(
                  row.label,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 11,
                    color: AppColors.secondaryText,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                flex: 5,
                child: Text(
                  row.value.isEmpty ? '—' : row.value,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.right,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: AppColors.primaryText,
                  ),
                ),
              ),
            ],
          ),
        ),
        if (!isLast)
          const Divider(height: 1, thickness: 1, color: Color(0xFFF0F3F8)),
      ],
    );
  }

  void _showEditDialog(BuildContext context, StudentProfileModel profile) {
    final phoneController = TextEditingController(
      text: profile.emergencyPhone ?? '',
    );
    final bloodGroupController = TextEditingController(
      text: profile.bloodGroup ?? '',
    );
    final notesController = TextEditingController(
      text: profile.medicalNotes ?? '',
    );
    String? docUrl = profile.documentUrl;
    String? docName =
        (profile.documentUrl != null && profile.documentUrl!.isNotEmpty)
        ? 'Medical_or_ID_Document.pdf'
        : null;

    showDialog(
      context: context,
      builder: (dialogCtx) => StatefulBuilder(
        builder: (stCtx, setDialogState) => AlertDialog(
          title: const Text(
            'Edit Emergency & Health',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
          ),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: phoneController,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'Emergency Phone Number',
                    hintText: '+91 9876543210',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: bloodGroupController,
                  decoration: const InputDecoration(
                    labelText: 'Blood Group',
                    hintText: 'e.g. O+, B-, AB+',
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: notesController,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Medical Notes / Allergies',
                    hintText: 'Any known conditions or allergies',
                  ),
                ),
                const SizedBox(height: 14),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppColors.scaffoldBackground,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'Medical / ID Document',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: AppColors.secondaryText,
                            ),
                          ),
                          if (docName != null)
                            InkWell(
                              onTap: () {
                                setDialogState(() {
                                  docName = null;
                                  docUrl = null;
                                });
                              },
                              child: const Text(
                                'Remove',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: Colors.red,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      if (docName == null) ...[
                        OutlinedButton.icon(
                          onPressed: () async {
                            final doc = await DocumentPickerBottomSheet.show(
                              dialogCtx,
                              title: 'Attach Student Document',
                              subtitle:
                                  'Choose from device storage or take a photo with camera',
                              categoryPrefix: 'student_profile',
                            );
                            if (doc != null) {
                              setDialogState(() {
                                docName = doc.name;
                                docUrl = doc.url;
                              });
                            }
                          },
                          icon: const Icon(Icons.upload_file, size: 14),
                          label: const Text(
                            'Attach Document (Optional)',
                            style: TextStyle(fontSize: 11),
                          ),
                          style: OutlinedButton.styleFrom(
                            side: const BorderSide(color: AppColors.border),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                          ),
                        ),
                      ] else ...[
                        Row(
                          children: [
                            Icon(
                              docName!.toLowerCase().endsWith('.pdf')
                                  ? Icons.picture_as_pdf
                                  : Icons.camera_alt_outlined,
                              size: 16,
                              color: docName!.toLowerCase().endsWith('.pdf')
                                  ? const Color(0xFFB91C1C)
                                  : const Color(0xFF2563EB),
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: Text(
                                docName!,
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w500,
                                  color: AppColors.primaryText,
                                ),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogCtx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () {
                final newPhone = phoneController.text.trim();
                final newBlood = bloodGroupController.text.trim();
                final newNotes = notesController.text.trim();

                context.read<ProfileBloc>().add(
                  UpdateStudentProfileEvent(
                    emergencyPhone: newPhone.isNotEmpty ? newPhone : null,
                    bloodGroup: newBlood.isNotEmpty ? newBlood : null,
                    medicalNotes: newNotes.isNotEmpty ? newNotes : null,
                    documentUrl: docUrl,
                  ),
                );
                Navigator.pop(dialogCtx);
              },
              child: const Text('Save Changes'),
            ),
          ],
        ),
      ),
    );
  }
}
