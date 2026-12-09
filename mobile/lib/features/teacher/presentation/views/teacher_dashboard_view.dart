import 'dart:convert';
import 'package:flutter/material.dart';
import '../../../../core/network/api_endpoints.dart';
import '../../../../core/network/dio_client.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/storage/secure_storage_service.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/school_header_badge.dart';
import '../../../../core/widgets/user_avatar.dart';
import '../../../academics/models/classmate_birthday_model.dart';
import '../../../../core/widgets/dashboard_notices_empty_state.dart';
import '../../../../core/widgets/dashboard_quick_link_card.dart';
import '../../../academics/models/teacher_allocation_model.dart';
import '../../../academics/repository/academics_repository.dart';
import '../../../auth/models/user_model.dart';
import '../../../homework/bloc/homework_bloc.dart';
import '../../../leaves/bloc/leaves_bloc.dart';
import '../../../leaves/bloc/leaves_state.dart';
import '../../../profiles/bloc/profile_bloc.dart';
import '../../../profiles/bloc/profile_event.dart';
import '../../../profiles/bloc/profile_state.dart';
import '../../../profiles/models/staff_profile_model.dart';
import '../../../attendance/bloc/attendance_bloc.dart';
import '../../../attendance/bloc/attendance_state.dart';
import '../../../student/models/student_features_model.dart';
import '../../../student/repository/student_features_repository.dart';

class _TeacherMenuItem {
  final String key;
  final String defaultLabel;
  final String category;
  final IconData icon;
  final void Function(BuildContext) onTap;

  const _TeacherMenuItem({
    required this.key,
    required this.defaultLabel,
    this.category = 'General',
    required this.icon,
    required this.onTap,
  });
}

/// Clean, professional single-scroll overview layout for Teacher Dashboard.
/// Follows OEM Clean Light Theme principles with crisp typography and subtle borders.
class TeacherDashboardView extends StatefulWidget {
  final UserModel user;
  final TeacherAllocationsResponse? allocations;
  final void Function(
    int tabIndex, {
    int? attendanceSubTab,
    int? classesSubTab,
    int? leavesSubTab,
  })?
  onNavigateToTab;

  const TeacherDashboardView({
    super.key,
    required this.user,
    this.allocations,
    this.onNavigateToTab,
  });

  @override
  State<TeacherDashboardView> createState() => _TeacherDashboardViewState();
}

class _TeacherDashboardViewState extends State<TeacherDashboardView> {
  List<NoticeModel>? _cachedNotices;
  List<ClassmateBirthdayModel>? _homeroomBirthdays;
  List<String>? _customQuickLinkKeys;
  final SecureStorageService _storageService = SecureStorageService();

  static const List<String> _defaultQuickLinkKeys = [
    'mark_attendance',
    'my_attendance',
    'student_roster',
    'homework',
    'my_timetable',
    'student_leave_requests',
  ];

  @override
  void initState() {
    super.initState();
    _fetchInitialData();
    _fetchHomeroomBirthdays();
  }

  @override
  void didUpdateWidget(covariant TeacherDashboardView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.allocations?.homeroom == null &&
        widget.allocations?.homeroom != null) {
      _fetchHomeroomBirthdays();
    }
  }

  Future<void> _fetchHomeroomBirthdays() async {
    if (!mounted || widget.allocations?.homeroom == null) return;
    try {
      AcademicsRepository? academicsRepo;
      try {
        academicsRepo = context.read<AcademicsRepository>();
      } catch (_) {}
      if (academicsRepo != null) {
        final birthdays = await academicsRepo.getClassmatesBirthdays();
        if (mounted) {
          setState(() {
            _homeroomBirthdays = birthdays;
          });
        }
      }
    } catch (_) {}
  }

  Future<void> _fetchInitialData() async {
    if (!mounted) return;
    try {
      final savedKeysJson = await _storageService.read(
        'teacher_quick_links_${widget.user.id}',
      );
      if (savedKeysJson != null && savedKeysJson.isNotEmpty) {
        final decoded = jsonDecode(savedKeysJson);
        if (decoded is List) {
          final loadedKeys = decoded.map((e) => e.toString()).toList();
          if (loadedKeys.isNotEmpty && mounted) {
            setState(() {
              _customQuickLinkKeys = loadedKeys;
            });
          }
        }
      }
    } catch (_) {}

    try {
      if (!mounted) return;
      StudentFeaturesRepository? repo;
      try {
        repo = context.read<StudentFeaturesRepository>();
      } catch (_) {}
      if (repo != null) {
        final notices = await repo.getTeacherNotices();
        if (mounted) {
          setState(() {
            _cachedNotices = notices;
          });
        }
      }
    } catch (_) {}
  }

  Future<void> _saveQuickLinks(List<String> keys) async {
    setState(() {
      _customQuickLinkKeys = List<String>.from(keys);
    });
    try {
      await _storageService.write(
        'teacher_quick_links_${widget.user.id}',
        jsonEncode(keys),
      );
    } catch (_) {}
  }

  String? _todayAttendanceStatus(AttendanceState state) {
    if (state is! StaffAttendanceHistoryLoaded) return null;
    final today = DateTime.now();
    final todayKey =
        '${today.year}-${today.month.toString().padLeft(2, '0')}-${today.day.toString().padLeft(2, '0')}';
    for (final record in state.records) {
      if (record.attendanceDate.startsWith(todayKey)) return record.status;
    }
    return 'NOT_LOGGED';
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<ProfileBloc, ProfileState>(
      builder: (context, profileState) {
        final profile = profileState is StaffProfileLoaded
            ? profileState.profile
            : null;
        final availableCatalog = _getAvailableCatalog(profile);

        return Scaffold(
          backgroundColor: const Color(0xFFF4F8FF),
          body: RefreshIndicator(
            onRefresh: () async {
              context.read<ProfileBloc>().add(LoadStaffProfileEvent());
              try {
                final repo = context.read<StudentFeaturesRepository>();
                final notices = await repo.getTeacherNotices();
                if (mounted) setState(() => _cachedNotices = notices);
              } catch (_) {}
              await _fetchHomeroomBirthdays();
              await Future.delayed(const Duration(milliseconds: 300));
            },
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // BLOCK 1: School & User Header Card
                  _buildHeaderCard(context, profile),
                  const SizedBox(height: 16),

                  // BLOCK 2: Overview Section (2 Side-by-Side Metric Boxes)
                  _buildOverviewHeader(),
                  const SizedBox(height: 10),
                  _buildOverviewSection(context),
                  const SizedBox(height: 20),

                  if (_homeroomBirthdays != null &&
                      _homeroomBirthdays!.isNotEmpty) ...[
                    _buildTodayBirthdaysCard(context, _homeroomBirthdays!),
                    const SizedBox(height: 20),
                  ],

                  // BLOCK 3: Notices / Circulars Preview Box
                  _buildNoticesSection(context),
                  const SizedBox(height: 20),

                  // BLOCK 4: Quick Links Dynamic SaaS Grid
                  _buildQuickLinksSection(context, profile, availableCatalog),
                  const SizedBox(height: 24),

                  // BLOCK 5: SaaS Company Footer
                  _buildCompanyFooter(profile),
                  const SizedBox(height: 16),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  // --- 1. HEADER CARD ---
  Widget _buildHeaderCard(BuildContext context, StaffProfileModel? profile) {
    final rawSchoolName = profile?.schoolName?.trim();
    final schoolName = (rawSchoolName != null && rawSchoolName.isNotEmpty)
        ? rawSchoolName
        : (widget.user.schoolName?.trim().isNotEmpty == true
              ? widget.user.schoolName!.trim()
              : null);

    final teacherName =
        (profile?.firstName != null && profile!.firstName.trim().isNotEmpty)
        ? '${profile.firstName} ${profile.lastName}'.trim()
        : widget.user.displayName;

    final designation = profile?.designation?.trim();

    final isClassTeacher =
        widget.allocations?.homeroom != null || profile?.isClassTeacher == true;
    final homeroomInfo = widget.allocations?.homeroom != null
        ? '${widget.allocations!.homeroom!.className} ${widget.allocations!.homeroom!.sectionName}'
        : null;

    final headerCard = Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        gradient: AppColors.headerGradient,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: AppColors.indigo500.withValues(alpha: 0.25),
          width: 1.0,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x1F0F172A),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // School Name and Session Badge at top
                Row(
                  children: [
                    const Icon(
                      Icons.account_balance_outlined,
                      size: 14,
                      color: AppColors.indigo300,
                    ),
                    const SizedBox(width: 6),
                    Expanded(child: SchoolHeaderBadge(schoolName: schoolName)),
                    const SizedBox(width: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 7,
                        vertical: 2.5,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.2),
                        ),
                      ),
                      child: const Text(
                        '2026-2027',
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w600,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // Teacher Name
                Text(
                  teacherName,
                  style: const TextStyle(
                    fontSize: 19,
                    fontWeight: FontWeight.bold,
                    color: Colors.white,
                    letterSpacing: -0.3,
                  ),
                ),
                if (designation != null && designation.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    designation,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.slate300,
                    ),
                  ),
                ],
                if (isClassTeacher) ...[
                  const SizedBox(height: 6),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.indigo500.withValues(alpha: 0.25),
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(
                        color: AppColors.indigo400.withValues(alpha: 0.4),
                      ),
                    ),
                    child: Text(
                      homeroomInfo != null
                          ? 'Class Teacher: $homeroomInfo'
                          : 'Class Teacher',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: AppColors.indigo100,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 14),
          // Unified profile photo / monogram avatar
          UserAvatar(
            name: teacherName,
            avatarUrl: profile?.avatarUrl ?? widget.user.avatarUrl,
            radius: 32,
            fontSize: 16,
            backgroundGradient: AppColors.indigoGradient,
            border: Border.all(
              color: Colors.white.withValues(alpha: 0.35),
              width: 1.5,
            ),
            boxShadow: [
              BoxShadow(
                color: AppColors.indigo500.withValues(alpha: 0.4),
                blurRadius: 10,
                offset: const Offset(0, 4),
              ),
            ],
          ),
        ],
      ),
    );
    return InkWell(
      onTap: () => widget.onNavigateToTab?.call(4),
      borderRadius: BorderRadius.circular(16),
      child: headerCard,
    );
  }

  // --- 2. OVERVIEW SECTION (2 SUMMARY CARDS SIDE-BY-SIDE) ---
  Widget _buildOverviewHeader() {
    return const Text(
      'Overview',
      style: TextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w700,
        color: AppColors.primaryText,
        letterSpacing: -0.1,
      ),
    );
  }

  Widget _buildOverviewSection(BuildContext context) {
    return BlocBuilder<LeavesBloc, LeavesState>(
      builder: (context, leavesState) {
        int pendingLeaves = 0;
        if (leavesState is ClassStudentLeavesLoaded) {
          pendingLeaves = leavesState.leaves
              .where((a) => a.status == 'PENDING')
              .length;
        }

        return BlocBuilder<HomeworkBloc, HomeworkState>(
          builder: (context, hwState) {
            int activeHomework = 0;
            if (hwState is TeacherHomeworkLoaded) {
              activeHomework = hwState.homeworkList.length;
            }

            final assignedClassesCount =
                widget.allocations?.allocations.length ?? 0;

            return Row(
              children: [
                // Card 1: My Attendance & Classes
                Expanded(
                  child: Material(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(16),
                    child: InkWell(
                      onTap: () =>
                          widget.onNavigateToTab?.call(1, attendanceSubTab: 1),
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              spacing: 4,
                              runSpacing: 4,
                              children: [
                                const Text(
                                  'My Attendance & Classes',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                    color: AppColors.secondaryText,
                                  ),
                                ),
                                BlocBuilder<AttendanceBloc, AttendanceState>(
                                  builder: (context, attendanceState) {
                                    final status = _todayAttendanceStatus(
                                      attendanceState,
                                    );
                                    final isPresent = status == 'PRESENT';
                                    final isAbsent = status == 'ABSENT';
                                    final color = isPresent
                                        ? AppColors.success
                                        : isAbsent
                                        ? AppColors.error
                                        : AppColors.secondaryText;
                                    return Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: color.withValues(alpha: 0.08),
                                        borderRadius: BorderRadius.circular(6),
                                        border: Border.all(
                                          color: color.withValues(alpha: 0.22),
                                        ),
                                      ),
                                      child: Text(
                                        isPresent
                                            ? 'Recorded'
                                            : isAbsent
                                            ? 'Absent'
                                            : 'No record',
                                        style: TextStyle(
                                          fontSize: 10,
                                          fontWeight: FontWeight.w600,
                                          color: color,
                                        ),
                                      ),
                                    );
                                  },
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            BlocBuilder<AttendanceBloc, AttendanceState>(
                              builder: (context, attendanceState) {
                                final status = _todayAttendanceStatus(
                                  attendanceState,
                                );
                                final label = status == 'PRESENT'
                                    ? 'Present'
                                    : status == 'ABSENT'
                                    ? 'Absent'
                                    : 'Not Logged';
                                return Text(
                                  label,
                                  style: TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.bold,
                                    color: AppColors.primaryText,
                                    letterSpacing: -0.5,
                                  ),
                                );
                              },
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '$assignedClassesCount Assigned Classes',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),

                // Card 2: Pending Actions (Leaves + Homework)
                Expanded(
                  child: Material(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(16),
                    child: InkWell(
                      onTap: () =>
                          widget.onNavigateToTab?.call(3, leavesSubTab: 1),
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Wrap(
                              alignment: WrapAlignment.spaceBetween,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              spacing: 4,
                              runSpacing: 4,
                              children: [
                                const Text(
                                  'Pending Actions',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                    color: AppColors.secondaryText,
                                  ),
                                ),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: pendingLeaves > 0
                                        ? const Color(0xFFFFFBEB)
                                        : const Color(0xFFF1F5F9),
                                    borderRadius: BorderRadius.circular(6),
                                    border: Border.all(
                                      color: pendingLeaves > 0
                                          ? const Color(0xFFFDE68A)
                                          : AppColors.border,
                                    ),
                                  ),
                                  child: Text(
                                    pendingLeaves > 0 ? 'Review' : 'Clear',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w600,
                                      color: pendingLeaves > 0
                                          ? const Color(0xFFB45309)
                                          : AppColors.secondaryText,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              '$pendingLeaves Pending',
                              style: const TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.bold,
                                color: AppColors.primaryText,
                                letterSpacing: -0.5,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '$activeHomework Active Homework',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Widget _buildTodayBirthdaysCard(
    BuildContext context,
    List<ClassmateBirthdayModel> birthdays,
  ) {
    final homeroom = widget.allocations?.homeroom;
    final classLabel = homeroom != null
        ? '${homeroom.className} ${homeroom.sectionName}'
        : 'Homeroom';

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.cake_outlined,
                    size: 16,
                    color: AppColors.primaryAccent,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    "Today's Class Birthdays ($classLabel)",
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primaryText,
                    ),
                  ),
                ],
              ),
              InkWell(
                onTap: () => widget.onNavigateToTab?.call(2, classesSubTab: 9),
                child: const Text(
                  'View All',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: AppColors.primaryAccent,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ...birthdays
              .take(3)
              .map(
                (b) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      UserAvatar(
                        name: b.fullName,
                        avatarUrl: b.avatarUrl,
                        radius: 17,
                        fontSize: 12,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              b.fullName,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: AppColors.primaryText,
                              ),
                            ),
                            Text(
                              'Roll No: ${b.rollNumber ?? "-"}',
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.indigo50,
                          borderRadius: BorderRadius.circular(4),
                          border: Border.all(color: AppColors.indigo100),
                        ),
                        child: Text(
                          b.birthdayFormatted.isNotEmpty
                              ? b.birthdayFormatted
                              : 'Today',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: AppColors.primaryAccent,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
        ],
      ),
    );
  }

  // --- 3. NOTICES / CIRCULARS PREVIEW BOX ---
  Future<void> _openPostClassNoticeModal(BuildContext context) async {
    final client = context.read<DioClient>();
    final noticesRepository = context.read<StudentFeaturesRepository>();
    final titleCtrl = TextEditingController();
    final contentCtrl = TextEditingController();
    String priority = 'NORMAL';
    String? selectedClassId;
    bool submitting = false;

    List<Map<String, String>> classOptions = [];
    try {
      final res = await client.get(ApiEndpoints.myAllocations);
      final response = res.data;
      if (response is! Map) {
        throw const FormatException('Unexpected teacher allocations response.');
      }
      final rawData = response['data'];
      final data = rawData is Map ? rawData : response;
      final seen = <String>{};
      void addClass(dynamic value) {
        if (value is! Map) return;
        final cid = value['class_id']?.toString() ?? '';
        final cname = value['class_name']?.toString() ?? 'Class';
        if (cid.isNotEmpty && seen.add(cid)) {
          classOptions.add({'id': cid, 'name': cname});
        }
      }

      addClass(data['homeroom']);
      final rawAllocations = data['allocations'];
      if (rawAllocations is List) {
        for (final allocation in rawAllocations) {
          addClass(allocation);
        }
      } else {
        throw const FormatException('Teacher allocations are missing.');
      }
      if (classOptions.isNotEmpty) selectedClassId = classOptions.first['id'];
    } catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to load taught classes: $error')),
        );
      }
    }

    if (!context.mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) => StatefulBuilder(
        builder: (stCtx, setModalState) => Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            16,
            20,
            MediaQuery.of(sheetCtx).viewInsets.bottom + 24,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text(
                      'Post Class Notice',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => Navigator.of(sheetCtx).pop(),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                if (classOptions.isEmpty)
                  const Text(
                    'No classes allocated to you yet.',
                    style: TextStyle(color: Colors.redAccent),
                  )
                else ...[
                  DropdownButtonFormField<String>(
                    value: selectedClassId,
                    decoration: const InputDecoration(
                      labelText: 'Target Class',
                      border: OutlineInputBorder(),
                    ),
                    items: classOptions
                        .map(
                          (c) => DropdownMenuItem(
                            value: c['id'],
                            child: Text(c['name']!),
                          ),
                        )
                        .toList(),
                    onChanged: (v) => setModalState(() => selectedClassId = v),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: titleCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Notice Title',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: contentCtrl,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Message for Students',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: priority,
                    decoration: const InputDecoration(
                      labelText: 'Priority',
                      border: OutlineInputBorder(),
                    ),
                    items: const [
                      DropdownMenuItem(value: 'NORMAL', child: Text('Normal')),
                      DropdownMenuItem(value: 'URGENT', child: Text('Urgent')),
                      DropdownMenuItem(value: 'INFO', child: Text('Info')),
                    ],
                    onChanged: (v) {
                      if (v != null) setModalState(() => priority = v);
                    },
                  ),
                  const SizedBox(height: 16),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF1677F2),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                      ),
                      onPressed: submitting
                          ? null
                          : () async {
                              if (titleCtrl.text.trim().isEmpty ||
                                  contentCtrl.text.trim().isEmpty ||
                                  selectedClassId == null) {
                                return;
                              }
                              setModalState(() => submitting = true);
                              try {
                                await client.post(
                                  '${ApiEndpoints.teacherNotices}',
                                  data: {
                                    'title': titleCtrl.text.trim(),
                                    'content': contentCtrl.text.trim(),
                                    'target_class_id': selectedClassId,
                                    'priority': priority,
                                  },
                                );
                                String? refreshError;
                                try {
                                  final notices = await noticesRepository
                                      .getTeacherNotices();
                                  if (mounted) {
                                    setState(() => _cachedNotices = notices);
                                  }
                                } catch (error) {
                                  refreshError = error.toString();
                                }
                                if (!context.mounted) return;
                                if (sheetCtx.mounted) {
                                  Navigator.of(sheetCtx).pop();
                                }
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      refreshError == null
                                          ? 'Class notice published!'
                                          : 'Class notice published, but dashboard refresh failed: $refreshError',
                                    ),
                                  ),
                                );
                              } catch (e) {
                                setModalState(() => submitting = false);
                                if (context.mounted && sheetCtx.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(content: Text('Failed: $e')),
                                  );
                                }
                              }
                            },
                      child: Text(
                        submitting ? 'Publishing...' : 'Publish Notice',
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildNoticesHeader(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 10),
      child: Row(
        children: [
          const Icon(
            Icons.campaign_outlined,
            size: 18,
            color: Color(0xFF1677F2),
          ),
          const SizedBox(width: 8),
          const Expanded(
            child: Text(
              'Notices & Circulars',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: Color(0xFF14233F),
                letterSpacing: -0.1,
              ),
            ),
          ),
          InkWell(
            onTap: () => _openPostClassNoticeModal(context),
            borderRadius: BorderRadius.circular(6),
            child: const Padding(
              padding: EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.add_circle_outline,
                    size: 15,
                    color: Color(0xFF1677F2),
                  ),
                  SizedBox(width: 3),
                  Text(
                    'Post',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF1677F2),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 4),
          InkWell(
            onTap: () => _openNoticesModal(context),
            borderRadius: BorderRadius.circular(6),
            child: const Padding(
              padding: EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    'View All',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: Color(0xFF1677F2),
                    ),
                  ),
                  Icon(
                    Icons.chevron_right_rounded,
                    size: 16,
                    color: Color(0xFF1677F2),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildNoticesSection(BuildContext context) {
    final notices = _cachedNotices ?? [];

    if (notices.isEmpty) {
      return Container(
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: AppColors.border),
          boxShadow: const [
            BoxShadow(
              color: Color(0x080F172A),
              blurRadius: 8,
              offset: Offset(0, 2),
            ),
          ],
        ),
        child: Column(
          children: [
            _buildNoticesHeader(context),
            const Divider(color: AppColors.border, height: 1),
            const DashboardNoticesEmptyState(),
          ],
        ),
      );
    }

    final previewList = notices.take(2).toList();

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        children: [
          _buildNoticesHeader(context),
          const Divider(color: AppColors.border, height: 1),
          ListView.separated(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: previewList.length,
            separatorBuilder: (context, index) =>
                const Divider(height: 1, color: AppColors.border),
            itemBuilder: (context, idx) {
              final notice = previewList[idx];
              return _buildNoticeItem(context, notice);
            },
          ),
        ],
      ),
    );
  }

  Widget _buildNoticeItem(BuildContext context, NoticeModel notice) {
    return InkWell(
      onTap: () => _showNoticeDetail(context, notice),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    notice.publishedAt.isNotEmpty
                        ? notice.publishedAt
                        : 'Latest',
                    style: const TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w500,
                      color: AppColors.secondaryText,
                    ),
                  ),
                ),
                if (notice.priority == 'URGENT')
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 5,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: const Color(0xFFFEF2F2),
                      borderRadius: BorderRadius.circular(3),
                      border: Border.all(color: const Color(0xFFFECACA)),
                    ),
                    child: const Text(
                      'URGENT',
                      style: TextStyle(
                        fontSize: 9,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFFDC2626),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              notice.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.primaryText,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              notice.content,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 12,
                height: 1.35,
                color: AppColors.secondaryText,
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showNoticeDetail(BuildContext context, NoticeModel notice) {
    showDialog(
      context: context,
      builder: (dCtx) {
        return AlertDialog(
          backgroundColor: AppColors.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(8),
            side: const BorderSide(color: AppColors.border),
          ),
          title: Text(
            notice.title,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.bold,
              color: AppColors.primaryText,
            ),
          ),
          content: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (notice.publishedAt.isNotEmpty)
                  Text(
                    'Published on: ${notice.publishedAt}',
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.secondaryText,
                    ),
                  ),
                const SizedBox(height: 12),
                Text(
                  notice.content,
                  style: const TextStyle(
                    fontSize: 13,
                    height: 1.45,
                    color: AppColors.primaryText,
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dCtx).pop(),
              child: const Text('Close'),
            ),
          ],
        );
      },
    );
  }

  void _openNoticesModal(BuildContext context) {
    final notices = _cachedNotices ?? [];
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(12)),
      ),
      builder: (bCtx) {
        return DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.8,
          maxChildSize: 0.95,
          minChildSize: 0.4,
          builder: (_, scrollCtrl) {
            return _TeacherNoticesModalContent(
              notices: notices,
              scrollController: scrollCtrl,
              onSelectNotice: (notice) {
                Navigator.of(bCtx).pop();
                _showNoticeDetail(context, notice);
              },
            );
          },
        );
      },
    );
  }

  // --- 4. QUICK LINKS GRID ---
  Widget _buildQuickLinksHeader(
    List<({_TeacherMenuItem item, String label})> availableCatalog,
  ) {
    return Row(
      children: [
        Expanded(
          child: Row(
            children: const [
              Icon(Icons.grid_view_rounded, size: 16, color: Color(0xFF1677F2)),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Quick Links',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF14233F),
                    letterSpacing: -0.1,
                  ),
                ),
              ),
            ],
          ),
        ),
        InkWell(
          key: const Key('customize_quick_links_btn'),
          onTap: () => _showCustomizeQuickLinksModal(context, availableCatalog),
          borderRadius: BorderRadius.circular(6),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: const [
                Icon(Icons.tune_rounded, size: 14, color: Color(0xFF1677F2)),
                SizedBox(width: 4),
                Text(
                  'Customize',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF1677F2),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  List<({_TeacherMenuItem item, String label})> _getAvailableCatalog(
    StaffProfileModel? profile,
  ) {
    final teacherMenusConfig =
        (profile?.menuConfig?['teacher_menus'] as Map<String, dynamic>?) ?? {};

    final allCatalogItems = [
      _TeacherMenuItem(
        key: 'mark_attendance',
        defaultLabel: 'Mark Attendance',
        category: 'Attendance & Schedule',
        icon: Icons.how_to_reg_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(1, attendanceSubTab: 0),
      ),
      _TeacherMenuItem(
        key: 'my_attendance',
        defaultLabel: 'My Attendance',
        category: 'Attendance & Schedule',
        icon: Icons.fact_check_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(1, attendanceSubTab: 1),
      ),
      _TeacherMenuItem(
        key: 'student_roster',
        defaultLabel: 'Student Roster',
        category: 'Academics & Teaching',
        icon: Icons.groups_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 0),
      ),
      _TeacherMenuItem(
        key: 'homework',
        defaultLabel: 'Homework',
        category: 'Academics & Teaching',
        icon: Icons.assignment_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 1),
      ),
      _TeacherMenuItem(
        key: 'my_timetable',
        defaultLabel: 'My Timetable',
        category: 'Attendance & Schedule',
        icon: Icons.calendar_month_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 6),
      ),
      _TeacherMenuItem(
        key: 'student_leave_requests',
        defaultLabel: 'Student Leave Requests',
        category: 'Leaves & Approvals',
        icon: Icons.pending_actions_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(3, leavesSubTab: 1),
      ),
      _TeacherMenuItem(
        key: 'my_leaves',
        defaultLabel: 'My Leaves',
        category: 'Leaves & Approvals',
        icon: Icons.beach_access_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(3, leavesSubTab: 0),
      ),
      _TeacherMenuItem(
        key: 'examinations',
        defaultLabel: 'Examinations',
        category: 'Academics & Teaching',
        icon: Icons.assignment_turned_in_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 4),
      ),
      _TeacherMenuItem(
        key: 'study_materials',
        defaultLabel: 'Study Materials',
        category: 'Academics & Teaching',
        icon: Icons.menu_book_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 2),
      ),
      _TeacherMenuItem(
        key: 'substitutions',
        defaultLabel: 'Substitutions',
        category: 'Attendance & Schedule',
        icon: Icons.swap_horiz_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 7),
      ),
      _TeacherMenuItem(
        key: 'online_classes',
        defaultLabel: 'Online Classes',
        category: 'Academics & Teaching',
        icon: Icons.video_camera_front_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 8),
      ),
      _TeacherMenuItem(
        key: 'update_student_details',
        defaultLabel: 'Update Student Details',
        category: 'Academics & Teaching',
        icon: Icons.manage_accounts_outlined,
        onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 5),
      ),
      if (widget.allocations?.homeroom != null ||
          profile?.isClassTeacher == true)
        _TeacherMenuItem(
          key: 'class_birthdays',
          defaultLabel: 'Class Birthdays',
          category: 'Academics & Teaching',
          icon: Icons.cake_outlined,
          onTap: (c) => widget.onNavigateToTab?.call(2, classesSubTab: 9),
        ),
    ];

    const menuToSchoolModule = <String, String>{
      'mark_attendance': 'attendance',
      'my_attendance': 'attendance',
      'homework': 'homework',
      'my_timetable': 'timetable',
      'substitutions': 'timetable',
      'online_classes': 'timetable',
      'student_leave_requests': 'leaves',
      'my_leaves': 'leaves',
      'examinations': 'exams',
      'study_materials': 'materials',
    };

    final available = <({_TeacherMenuItem item, String label})>[];
    for (final item in allCatalogItems) {
      final schoolModuleKey = menuToSchoolModule[item.key];
      if (schoolModuleKey != null &&
          profile?.isModuleEnabled(schoolModuleKey) == false) {
        continue;
      }
      final cfg = teacherMenusConfig[item.key];
      bool enabled = true;
      String label = item.defaultLabel;
      if (cfg is Map<String, dynamic>) {
        if (cfg['enabled'] == false) {
          enabled = false;
        }
        if (cfg['label'] != null &&
            (cfg['label'] as String).trim().isNotEmpty) {
          label = cfg['label'] as String;
        }
      }
      if (enabled) {
        available.add((item: item, label: label));
      }
    }
    return available;
  }

  Widget _buildQuickLinksSection(
    BuildContext context,
    StaffProfileModel? profile,
    List<({_TeacherMenuItem item, String label})> availableCatalog,
  ) {
    // Determine active keys based on user preferences or defaults
    final activeKeys = _customQuickLinkKeys ?? _defaultQuickLinkKeys;
    final activeItems = <({_TeacherMenuItem item, String label})>[];

    for (final key in activeKeys) {
      final match = availableCatalog.where((e) => e.item.key == key);
      if (match.isNotEmpty) {
        activeItems.add(match.first);
      }
    }

    // Fallback if user had no matches
    if (activeItems.isEmpty && availableCatalog.isNotEmpty) {
      activeItems.addAll(availableCatalog.take(6));
    }

    final totalTileCount = activeItems.length + 1;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE3ECF8)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        children: [
          _buildQuickLinksHeader(availableCatalog),
          const SizedBox(height: 12),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: totalTileCount,
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 3,
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
              childAspectRatio: MediaQuery.sizeOf(context).width < 360
                  ? 1.0
                  : 1.15,
            ),
            itemBuilder: (context, idx) {
              if (idx < activeItems.length) {
                final entry = activeItems[idx];
                return DashboardQuickLinkCard(
                  label: entry.label,
                  icon: entry.item.icon,
                  colorIndex: idx,
                  onTap: () {
                    try {
                      entry.item.onTap(context);
                    } catch (_) {}
                  },
                );
              }
              // Last tile is "+ Add Menu"
              return _buildAddMenuCard(context, availableCatalog);
            },
          ),
        ],
      ),
    );
  }

  Widget _buildAddMenuCard(
    BuildContext context,
    List<({_TeacherMenuItem item, String label})> availableCatalog,
  ) {
    return Material(
      color: AppColors.scaffoldBackground,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        key: const Key('add_menu_tile'),
        onTap: () => _showCustomizeQuickLinksModal(context, availableCatalog),
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: EdgeInsets.symmetric(
            vertical: MediaQuery.sizeOf(context).width < 400 ? 4 : 12,
            horizontal: 4,
          ),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: AppColors.primaryAccent.withValues(alpha: 0.35),
              width: 1.2,
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                width: MediaQuery.sizeOf(context).width < 400 ? 30 : 38,
                height: MediaQuery.sizeOf(context).width < 400 ? 30 : 38,
                decoration: BoxDecoration(
                  color: AppColors.indigo50,
                  shape: BoxShape.circle,
                  border: Border.all(color: AppColors.indigo100),
                ),
                child: const Icon(
                  Icons.add_rounded,
                  size: 22,
                  color: AppColors.primaryAccent,
                ),
              ),
              SizedBox(height: MediaQuery.sizeOf(context).width < 400 ? 4 : 8),
              const Text(
                'Add Menu',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: AppColors.primaryAccent,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showCustomizeQuickLinksModal(
    BuildContext context,
    List<({_TeacherMenuItem item, String label})> allCatalog,
  ) {
    final currentKeys = _customQuickLinkKeys ?? _defaultQuickLinkKeys;
    final selectedKeys = Set<String>.from(currentKeys);

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) {
        return StatefulBuilder(
          builder: (modalCtx, setModalState) {
            return Material(
              color: AppColors.surface,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(20),
              ),
              clipBehavior: Clip.antiAlias,
              child: SizedBox(
                height: MediaQuery.of(context).size.height * 0.75,
                child: Column(
                  children: [
                    // Drag handle & Header
                    Container(
                      margin: const EdgeInsets.only(top: 10, bottom: 6),
                      width: 40,
                      height: 4,
                      decoration: BoxDecoration(
                        color: AppColors.border,
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 10, 16, 12),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                'Customize Quick Links',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.bold,
                                  color: AppColors.primaryText,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${selectedKeys.length} shortcuts selected',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.secondaryText,
                                ),
                              ),
                            ],
                          ),
                          TextButton(
                            onPressed: () {
                              setModalState(() {
                                selectedKeys.clear();
                                selectedKeys.addAll(_defaultQuickLinkKeys);
                              });
                            },
                            child: const Text(
                              'Reset Default',
                              style: TextStyle(
                                fontSize: 13,
                                color: AppColors.primaryAccent,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1, color: AppColors.border),
                    // List of all catalog items
                    Expanded(
                      child: ListView.separated(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 8,
                        ),
                        itemCount: allCatalog.length,
                        separatorBuilder: (context, index) =>
                            const Divider(height: 1, color: AppColors.border),
                        itemBuilder: (context, index) {
                          final entry = allCatalog[index];
                          final isSelected = selectedKeys.contains(
                            entry.item.key,
                          );

                          return ListTile(
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 4,
                            ),
                            leading: Container(
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? AppColors.indigo50
                                    : const Color(0xFFF1F5F9),
                                shape: BoxShape.circle,
                              ),
                              child: Icon(
                                entry.item.icon,
                                size: 20,
                                color: isSelected
                                    ? AppColors.primaryAccent
                                    : AppColors.secondaryText,
                              ),
                            ),
                            title: Text(
                              entry.label,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: isSelected
                                    ? FontWeight.w600
                                    : FontWeight.normal,
                                color: AppColors.primaryText,
                              ),
                            ),
                            subtitle: Text(
                              entry.item.category,
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                            trailing: Checkbox(
                              value: isSelected,
                              activeColor: AppColors.primaryAccent,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(4),
                              ),
                              onChanged: (val) {
                                setModalState(() {
                                  if (val == true) {
                                    selectedKeys.add(entry.item.key);
                                  } else {
                                    if (selectedKeys.length > 1) {
                                      selectedKeys.remove(entry.item.key);
                                    } else {
                                      ScaffoldMessenger.of(
                                        context,
                                      ).showSnackBar(
                                        const SnackBar(
                                          content: Text(
                                            'At least 1 shortcut is required.',
                                          ),
                                          duration: Duration(seconds: 2),
                                        ),
                                      );
                                    }
                                  }
                                });
                              },
                            ),
                            onTap: () {
                              setModalState(() {
                                if (isSelected) {
                                  if (selectedKeys.length > 1) {
                                    selectedKeys.remove(entry.item.key);
                                  } else {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text(
                                          'At least 1 shortcut is required.',
                                        ),
                                        duration: Duration(seconds: 2),
                                      ),
                                    );
                                  }
                                } else {
                                  selectedKeys.add(entry.item.key);
                                }
                              });
                            },
                          );
                        },
                      ),
                    ),
                    // Bottom Save Button
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: const BoxDecoration(
                        color: AppColors.surface,
                        border: Border(
                          top: BorderSide(color: AppColors.border),
                        ),
                      ),
                      child: SafeArea(
                        child: SizedBox(
                          width: double.infinity,
                          child: ElevatedButton(
                            onPressed: () {
                              _saveQuickLinks(selectedKeys.toList());
                              Navigator.of(sheetContext).pop();
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(
                                  content: Text('Quick links updated!'),
                                  duration: Duration(seconds: 2),
                                ),
                              );
                            },
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primaryText,
                              foregroundColor: AppColors.surface,
                              padding: const EdgeInsets.symmetric(vertical: 14),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                            child: const Text(
                              'Save Quick Links',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  // --- 5. SAAS COMPANY FOOTER ---
  Widget _buildCompanyFooter(StaffProfileModel? profile) {
    final footer = profile?.menuConfig?['company_footer']?.toString().trim();
    final footerText = (footer != null && footer.isNotEmpty)
        ? footer
        : 'Powered by Samagra';

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: AppColors.border),
      ),
      child: Center(
        child: Text(
          footerText,
          style: const TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w500,
            color: AppColors.secondaryText,
            letterSpacing: 0.2,
          ),
        ),
      ),
    );
  }
}

class _TeacherNoticesModalContent extends StatefulWidget {
  final List<NoticeModel> notices;
  final ScrollController scrollController;
  final void Function(NoticeModel) onSelectNotice;

  const _TeacherNoticesModalContent({
    required this.notices,
    required this.scrollController,
    required this.onSelectNotice,
  });

  @override
  State<_TeacherNoticesModalContent> createState() =>
      _TeacherNoticesModalContentState();
}

class _TeacherNoticesModalContentState
    extends State<_TeacherNoticesModalContent> {
  String? _selectedMonth;
  DateTime? _selectedDate;

  String _formatMonthYear(String yearMonth) {
    final parts = yearMonth.split('-');
    if (parts.length < 2) return yearMonth;
    final year = parts[0];
    final mInt = int.tryParse(parts[1]) ?? 1;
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
    final mName = (mInt >= 1 && mInt <= 12) ? months[mInt - 1] : parts[1];
    return '$mName $year';
  }

  String _formatFullDate(DateTime date) {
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
    final monthName = months[date.month - 1];
    return '$day $monthName ${date.year}';
  }

  List<String> _getAvailableMonths(List<NoticeModel> notices) {
    final monthsSet = <String>{};
    final now = DateTime.now();
    final curMonth = '${now.year}-${now.month.toString().padLeft(2, '0')}';
    monthsSet.add(curMonth);

    for (final n in notices) {
      final dateStr = n.publishedAt.split('T')[0].split(' ')[0].trim();
      if (dateStr.length >= 7) {
        monthsSet.add(dateStr.substring(0, 7));
      }
    }
    final list = monthsSet.toList();
    list.sort((a, b) => b.compareTo(a));
    return list;
  }

  List<NoticeModel> _filterNotices(List<NoticeModel> notices) {
    return notices.where((n) {
      final dateStr = n.publishedAt.split('T')[0].split(' ')[0].trim();
      if (_selectedDate != null) {
        final dStr =
            '${_selectedDate!.year}-${_selectedDate!.month.toString().padLeft(2, '0')}-${_selectedDate!.day.toString().padLeft(2, '0')}';
        if (dateStr != dStr) return false;
      } else if (_selectedMonth != null) {
        if (!dateStr.startsWith(_selectedMonth!)) return false;
      }
      return true;
    }).toList();
  }

  Future<void> _pickDate(BuildContext context) async {
    final now = DateTime.now();
    DateTime initial = _selectedDate ?? now;
    if (_selectedMonth != null && _selectedDate == null) {
      final parts = _selectedMonth!.split('-');
      if (parts.length == 2) {
        final y = int.tryParse(parts[0]) ?? now.year;
        final m = int.tryParse(parts[1]) ?? now.month;
        initial = DateTime(y, m, 1);
      }
    }

    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2024),
      lastDate: DateTime(2030),
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: const ColorScheme.light(
              primary: AppColors.primaryAccent,
              onPrimary: AppColors.surface,
              surface: AppColors.surface,
              onSurface: AppColors.primaryText,
            ),
          ),
          child: child!,
        );
      },
    );

    if (picked != null) {
      setState(() {
        _selectedDate = picked;
        _selectedMonth =
            '${picked.year}-${picked.month.toString().padLeft(2, '0')}';
      });
    }
  }

  void _clearFilters() {
    setState(() {
      _selectedMonth = null;
      _selectedDate = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final availableMonths = _getAvailableMonths(widget.notices);
    final hasActiveFilter = _selectedMonth != null || _selectedDate != null;
    final filtered = _filterNotices(widget.notices);

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  const Text(
                    'School Circulars',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                      color: AppColors.primaryText,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.scaffoldBackground,
                      borderRadius: BorderRadius.circular(4),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Text(
                      '${filtered.length}',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: AppColors.primaryAccent,
                      ),
                    ),
                  ),
                ],
              ),
              IconButton(
                icon: const Icon(Icons.close, size: 20),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          const SizedBox(height: 8),

          // Filter bar
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    // Month dropdown
                    Expanded(
                      child: Container(
                        height: 38,
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        decoration: BoxDecoration(
                          color: AppColors.scaffoldBackground,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                            color:
                                _selectedMonth != null && _selectedDate == null
                                ? AppColors.primaryAccent
                                : AppColors.border,
                          ),
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<String?>(
                            value: _selectedMonth,
                            isExpanded: true,
                            icon: const Icon(Icons.arrow_drop_down, size: 20),
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: AppColors.primaryText,
                            ),
                            hint: const Row(
                              children: [
                                Icon(
                                  Icons.calendar_month_outlined,
                                  size: 14,
                                  color: AppColors.secondaryText,
                                ),
                                SizedBox(width: 4),
                                Text(
                                  'All Months',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: AppColors.primaryText,
                                  ),
                                ),
                              ],
                            ),
                            items: [
                              const DropdownMenuItem<String?>(
                                value: null,
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.calendar_month_outlined,
                                      size: 14,
                                      color: AppColors.secondaryText,
                                    ),
                                    SizedBox(width: 4),
                                    Text(
                                      'All Months',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: AppColors.primaryText,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              ...availableMonths.map((m) {
                                return DropdownMenuItem<String?>(
                                  value: m,
                                  child: Row(
                                    children: [
                                      const Icon(
                                        Icons.calendar_today_outlined,
                                        size: 13,
                                        color: AppColors.secondaryText,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        _formatMonthYear(m),
                                        style: const TextStyle(fontSize: 12),
                                      ),
                                    ],
                                  ),
                                );
                              }),
                            ],
                            onChanged: (val) {
                              setState(() {
                                _selectedMonth = val;
                                if (_selectedDate != null && val != null) {
                                  final dMonth =
                                      '${_selectedDate!.year}-${_selectedDate!.month.toString().padLeft(2, '0')}';
                                  if (dMonth != val) {
                                    _selectedDate = null;
                                  }
                                }
                              });
                            },
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),

                    // Date picker button
                    InkWell(
                      onTap: () => _pickDate(context),
                      borderRadius: BorderRadius.circular(6),
                      child: Container(
                        height: 38,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        decoration: BoxDecoration(
                          color: _selectedDate != null
                              ? AppColors.primaryAccent.withValues(alpha: 0.1)
                              : AppColors.scaffoldBackground,
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                            color: _selectedDate != null
                                ? AppColors.primaryAccent
                                : AppColors.border,
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              Icons.event_outlined,
                              size: 15,
                              color: _selectedDate != null
                                  ? AppColors.primaryAccent
                                  : AppColors.secondaryText,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              _selectedDate != null
                                  ? '${_selectedDate!.day.toString().padLeft(2, '0')}/${_selectedDate!.month.toString().padLeft(2, '0')}'
                                  : 'Pick Date',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: _selectedDate != null
                                    ? AppColors.primaryAccent
                                    : AppColors.primaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),

                    if (hasActiveFilter) ...[
                      const SizedBox(width: 6),
                      InkWell(
                        onTap: _clearFilters,
                        borderRadius: BorderRadius.circular(6),
                        child: Container(
                          height: 38,
                          width: 34,
                          decoration: BoxDecoration(
                            color: AppColors.scaffoldBackground,
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.close,
                            size: 15,
                            color: AppColors.secondaryText,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),

                if (hasActiveFilter) ...[
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      const Text(
                        'Filtered: ',
                        style: TextStyle(
                          fontSize: 10,
                          color: AppColors.secondaryText,
                        ),
                      ),
                      Text(
                        _selectedDate != null
                            ? _formatFullDate(_selectedDate!)
                            : _formatMonthYear(_selectedMonth!),
                        style: const TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.bold,
                          color: AppColors.primaryAccent,
                        ),
                      ),
                      const Spacer(),
                      InkWell(
                        onTap: _clearFilters,
                        child: const Text(
                          'Clear',
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w600,
                            color: AppColors.primaryAccent,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 8),
          const Divider(height: 1, color: AppColors.border),

          Expanded(
            child: filtered.isEmpty
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.event_busy_outlined,
                          size: 32,
                          color: AppColors.secondaryText,
                        ),
                        const SizedBox(height: 8),
                        Text(
                          hasActiveFilter
                              ? 'No circulars found for the selected filter.'
                              : 'No circulars available at this moment.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.secondaryText,
                          ),
                        ),
                        if (hasActiveFilter) ...[
                          const SizedBox(height: 8),
                          TextButton(
                            onPressed: _clearFilters,
                            child: const Text(
                              'Reset Filter & View All',
                              style: TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ],
                    ),
                  )
                : ListView.separated(
                    controller: widget.scrollController,
                    itemCount: filtered.length,
                    separatorBuilder: (context, index) =>
                        const Divider(height: 1, color: AppColors.border),
                    itemBuilder: (context, idx) {
                      final notice = filtered[idx];
                      return ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(
                          notice.title,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: AppColors.primaryText,
                          ),
                        ),
                        subtitle: Text(
                          notice.content,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.secondaryText,
                          ),
                        ),
                        trailing: Text(
                          notice.publishedAt.split('T')[0],
                          style: const TextStyle(
                            fontSize: 10,
                            color: AppColors.secondaryText,
                          ),
                        ),
                        onTap: () => widget.onSelectNotice(notice),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
