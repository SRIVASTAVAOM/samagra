import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/document_picker_bottom_sheet.dart';
import '../../../core/widgets/user_avatar.dart';
import '../bloc/profile_bloc.dart';
import '../bloc/profile_event.dart';
import '../bloc/profile_state.dart';
import '../models/staff_profile_model.dart';
import '../../auth/presentation/change_password_dialog.dart';
import '../../auth/repositories/auth_repository.dart';

class TeacherProfileView extends StatelessWidget {
  const TeacherProfileView({super.key});

  Future<void> _handlePhotoPick(
    BuildContext context,
    StaffProfileModel profile,
  ) async {
    final doc = await DocumentPickerBottomSheet.show(
      context,
      title: 'Upload Profile Photo',
      subtitle: 'Choose a JPG, PNG, or WebP photo (max 5 MB) from gallery or camera.',
      categoryPrefix: 'staff_photo',
    );

    if (doc != null &&
        doc.bytes != null &&
        doc.bytes!.isNotEmpty &&
        context.mounted) {
      if (doc.bytes!.length > 5 * 1024 * 1024) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Photo size must be 5 MB or smaller.'),
            backgroundColor: AppColors.error,
          ),
        );
        return;
      }
      context.read<ProfileBloc>().add(
        UploadStaffPhotoEvent(bytes: doc.bytes!, fileName: doc.name),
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
                  const Icon(Icons.error_outline, size: 36, color: AppColors.error),
                  const SizedBox(height: 12),
                  Text(
                    state.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 13, color: AppColors.secondaryText),
                  ),
                  const SizedBox(height: 16),
                  OutlinedButton(
                    onPressed: () {
                      context.read<ProfileBloc>().add(LoadStaffProfileEvent());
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

        if (state is StaffProfileLoaded) {
          return _buildProfileContent(context, state.profile);
        }

        return const SizedBox.shrink();
      },
    );
  }

  Widget _buildProfileContent(BuildContext context, StaffProfileModel p) {
    return ListView(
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
          child: Row(
            children: [
              Stack(
                children: [
                  UserAvatar(
                    name: p.fullName.isNotEmpty ? p.fullName : p.employeeCode,
                    avatarUrl: p.avatarUrl,
                    radius: 26,
                    fontSize: 21,
                    backgroundColor: const Color(0xFF00B4D8),
                    foregroundColor: Colors.white,
                    enablePreview: true,
                    previewSubtitle: (p.designation?.trim().isNotEmpty ?? false)
                        ? p.designation!.trim()
                        : ((p.qualification?.trim().isNotEmpty ?? false)
                            ? p.qualification!.trim()
                            : null),
                  ),
                  Positioned(
                    right: 0,
                    bottom: 0,
                    child: GestureDetector(
                      onTap: () => _handlePhotoPick(context, p),
                      child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0875E8),
                          shape: BoxShape.circle,
                          border: Border.all(
                            color: Colors.white,
                            width: 1.5,
                          ),
                        ),
                        child: const Icon(
                          Icons.camera_alt,
                          size: 11,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      p.fullName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Row(
                      children: [
                        const Icon(
                          Icons.badge_outlined,
                          size: 15,
                          color: Color(0xFFBFDBFE),
                        ),
                        const SizedBox(width: 5),
                        Expanded(
                          child: Text(
                            'Emp Code: ${p.employeeCode.isEmpty ? '—' : p.employeeCode}',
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
                    if (p.qualification?.isNotEmpty ?? false) ...[
                      const SizedBox(height: 3),
                      Row(
                        children: [
                          const Icon(
                            Icons.school_outlined,
                            size: 15,
                            color: Color(0xFFBFDBFE),
                          ),
                          const SizedBox(width: 5),
                          Expanded(
                            child: Text(
                              p.qualification!,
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
              IconButton(
                onPressed: () => _handlePhotoPick(context, p),
                tooltip: (p.avatarUrl != null && p.avatarUrl!.isNotEmpty)
                    ? 'Change Photo'
                    : 'Upload Photo',
                icon: const Icon(
                  Icons.add_a_photo_outlined,
                  color: Colors.white,
                  size: 20,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        _buildCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _buildCardHeading(
                title: 'Contact & Qualifications',
                icon: Icons.person_outline,
                trailing: TextButton.icon(
                  style: TextButton.styleFrom(
                    foregroundColor: const Color(0xFF0875E8),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 4,
                    ),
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
              ),
              const SizedBox(height: 6),
              _buildInfoRow(
                icon: Icons.call_outlined,
                iconColor: const Color(0xFF0875E8),
                iconBackground: const Color(0xFFEDF5FF),
                label: 'Phone Number',
                value: p.phone ?? 'Not Provided',
              ),
              _buildInfoRow(
                icon: Icons.contact_phone_outlined,
                iconColor: const Color(0xFF0E9F6E),
                iconBackground: const Color(0xFFEBFAF2),
                label: 'Emergency Phone',
                value: p.emergencyPhone ?? 'Not Provided',
              ),
              _buildInfoRow(
                icon: Icons.school_outlined,
                iconColor: const Color(0xFF805AD5),
                iconBackground: const Color(0xFFF3EEFF),
                label: 'Qualification',
                value: p.qualification ?? 'Not Provided',
              ),
              _buildInfoRow(
                icon: Icons.bloodtype_outlined,
                iconColor: const Color(0xFFE84767),
                iconBackground: const Color(0xFFFFEFF2),
                label: 'Blood Group',
                value: p.bloodGroup ?? 'Not Provided',
                isLast: true,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        _buildCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _buildCardHeading(
                title: 'Employment Information (Read-only)',
                icon: Icons.work_outline,
              ),
              const SizedBox(height: 6),
              _buildInfoRow(
                icon: Icons.calendar_month_outlined,
                iconColor: const Color(0xFF0875E8),
                iconBackground: const Color(0xFFEDF5FF),
                label: 'Joining Date & Time',
                value: _formatProfileDateTime(p.joiningDate),
              ),
              _buildInfoRow(
                icon: Icons.wc_outlined,
                iconColor: const Color(0xFF805AD5),
                iconBackground: const Color(0xFFF3EEFF),
                label: 'Gender',
                value: p.gender.isEmpty ? '—' : p.gender,
              ),
              _buildInfoRow(
                icon: Icons.cake_outlined,
                iconColor: const Color(0xFF0E9F6E),
                iconBackground: const Color(0xFFEBFAF2),
                label: 'Date of Birth',
                value: _formatProfileDate(p.dateOfBirth),
                isLast: true,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        _buildCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _buildCardHeading(
                title: 'Authorized Teaching Allocations',
                icon: Icons.menu_book_outlined,
              ),
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFF1F6FF),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFDCE9FF)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 1),
                      child: Icon(
                        Icons.info_outline,
                        size: 17,
                        color: Color(0xFF0875E8),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: p.allocations.isEmpty
                          ? const Text(
                              'No subject/class allocations currently assigned.',
                              style: TextStyle(
                                fontSize: 11,
                                height: 1.35,
                                color: AppColors.secondaryText,
                              ),
                            )
                          : Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                for (
                                  var index = 0;
                                  index < p.allocations.length;
                                  index++
                                ) ...[
                                  if (index > 0) const SizedBox(height: 9),
                                  Wrap(
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    spacing: 7,
                                    runSpacing: 4,
                                    children: [
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 7,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: Colors.white,
                                          borderRadius: BorderRadius.circular(
                                            6,
                                          ),
                                          border: Border.all(
                                            color: const Color(0xFFDCE9FF),
                                          ),
                                        ),
                                        child: Text(
                                          p.allocations[index].subjectCode,
                                          style: const TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                            color: AppColors.primaryText,
                                          ),
                                        ),
                                      ),
                                      Text(
                                        '${p.allocations[index].subjectName} • ${p.allocations[index].className} - ${p.allocations[index].sectionName}',
                                        style: const TextStyle(
                                          fontSize: 11,
                                          color: AppColors.primaryText,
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
            ],
          ),
        ),
        const SizedBox(height: 12),

        _buildCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _buildCardHeading(
                title: 'Account Security',
                icon: Icons.shield_outlined,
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
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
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
    Widget? trailing,
  }) {
    return Row(
      children: [
        Icon(icon, size: 18, color: const Color(0xFF0875E8)),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            title,
            maxLines: 1,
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

  Widget _buildInfoRow({
    required IconData icon,
    required Color iconColor,
    required Color iconBackground,
    required String label,
    required String value,
    bool isLast = false,
  }) {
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
                  color: iconBackground,
                  borderRadius: BorderRadius.circular(8),
                ),
                alignment: Alignment.center,
                child: Icon(icon, size: 15, color: iconColor),
              ),
              const SizedBox(width: 9),
              Expanded(
                flex: 5,
                child: Text(
                  label,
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
                  value.isEmpty ? '—' : value,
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

  String _formatProfileDateTime(String value) {
    final trimmedValue = value.trim();
    if (trimmedValue.isEmpty) return 'Not Provided';

    final date = DateTime.tryParse(trimmedValue);
    if (date == null) return trimmedValue;

    final localDate = date.isUtc ? date.toLocal() : date;
    final dateLabel = _formatDateParts(localDate);
    final includesTime = RegExp(
      r'(?:T|\s)\d{1,2}:\d{2}',
    ).hasMatch(trimmedValue);
    if (!includesTime) return dateLabel;

    final hour = localDate.hour % 12 == 0 ? 12 : localDate.hour % 12;
    final minute = localDate.minute.toString().padLeft(2, '0');
    final period = localDate.hour >= 12 ? 'PM' : 'AM';
    return '$dateLabel, $hour:$minute $period';
  }

  String _formatProfileDate(String value) {
    final trimmedValue = value.trim();
    if (trimmedValue.isEmpty) return '—';

    final date = DateTime.tryParse(trimmedValue);
    if (date == null) return trimmedValue;
    return _formatDateParts(date);
  }

  String _formatDateParts(DateTime date) {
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
    final day = date.day.toString().padLeft(2, '0');
    return '$day ${months[date.month - 1]} ${date.year}';
  }

  void _showEditDialog(BuildContext context, StaffProfileModel profile) {
    final phoneController = TextEditingController(text: profile.phone ?? '');
    final emergencyController =
        TextEditingController(text: profile.emergencyPhone ?? '');
    final qualController =
        TextEditingController(text: profile.qualification ?? '');
    final bloodGroupController =
        TextEditingController(text: profile.bloodGroup ?? '');

    showDialog(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text(
          'Edit Profile Details',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: phoneController,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Phone Number',
                  hintText: '+91 9876543210',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: emergencyController,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Emergency Phone',
                  hintText: '+91 9123456789',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: qualController,
                decoration: const InputDecoration(
                  labelText: 'Qualification',
                  hintText: 'e.g. M.Sc., B.Ed.',
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: bloodGroupController,
                decoration: const InputDecoration(
                  labelText: 'Blood Group',
                  hintText: 'e.g. B+, O+',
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
              final newEm = emergencyController.text.trim();
              final newQual = qualController.text.trim();
              final newBlood = bloodGroupController.text.trim();

              context.read<ProfileBloc>().add(
                    UpdateStaffProfileEvent(
                      phone: newPhone.isNotEmpty ? newPhone : null,
                      emergencyPhone: newEm.isNotEmpty ? newEm : null,
                      qualification: newQual.isNotEmpty ? newQual : null,
                      bloodGroup: newBlood.isNotEmpty ? newBlood : null,
                    ),
                  );
              Navigator.pop(dialogCtx);
            },
            child: const Text('Save Changes'),
          ),
        ],
      ),
    );
  }
}
