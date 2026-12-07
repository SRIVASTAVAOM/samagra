import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/theme/app_colors.dart';
import '../../auth/bloc/auth_bloc.dart';
import '../../auth/bloc/auth_event.dart';
import '../../auth/models/user_model.dart';
import '../../leaves/bloc/leaves_bloc.dart';
import '../../leaves/presentation/management_leave_approval_view.dart';
import '../../leaves/repository/leaves_repository.dart';
import '../models/admin_dashboard_model.dart';
import '../repository/admin_repository.dart';
import 'views/admin_dashboard_view.dart';

class AdminShell extends StatefulWidget {
  final UserModel user;

  const AdminShell({super.key, required this.user});

  @override
  State<AdminShell> createState() => _AdminShellState();
}

class _AdminShellState extends State<AdminShell> {
  int _currentIndex = 0;

  late final List<Widget> _pages;

  @override
  void initState() {
    super.initState();
    _pages = [
      AdminDashboardView(
        user: widget.user,
        onOpenLeavesTab: () => setState(() => _currentIndex = 1),
        onOpenNoticesTab: () => setState(() => _currentIndex = 2),
      ),
      BlocProvider(
        create: (ctx) => LeavesBloc(repository: ctx.read<LeavesRepository>()),
        child: Scaffold(
          backgroundColor: AppColors.scaffoldBackground,
          appBar: AppBar(
            toolbarHeight: 52,
            leadingWidth: 42,
            leading: Padding(
              padding: const EdgeInsets.only(left: 12, top: 11, bottom: 11),
              child: Image.asset(
                'assets/images/logo_icon.png',
                fit: BoxFit.contain,
              ),
            ),
            title: const Text(
              'Samagra',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: AppColors.primaryText,
              ),
            ),
            backgroundColor: Colors.white,
            surfaceTintColor: Colors.white,
            foregroundColor: AppColors.primaryText,
            elevation: 0,
            actions: [
              IconButton(
                icon: const Icon(Icons.notifications_none_rounded, size: 21),
                tooltip: 'Notices',
                onPressed: () => setState(() => _currentIndex = 2),
              ),
              IconButton(
                icon: const Icon(Icons.logout_rounded, size: 20),
                tooltip: 'Sign Out',
                onPressed: () {
                  context.read<AuthBloc>().add(LogoutRequestedEvent());
                },
              ),
            ],
          ),
          body: const ManagementLeaveApprovalView(),
        ),
      ),
      const AdminNoticesView(),
      _buildAdminProfileView(),
    ];
  }

  Widget _buildAdminProfileView() {
    final role = widget.user.primaryRole.toUpperCase();
    final accountType = role == 'ADMIN'
        ? 'School Administrator'
        : role == 'SUPER_ADMIN'
        ? 'Super Administrator'
        : role
              .split('_')
              .map(
                (word) => word.isEmpty
                    ? word
                    : '${word[0]}${word.substring(1).toLowerCase()}',
              )
              .join(' ');
    final email = widget.user.email ?? widget.user.identifier;

    return Scaffold(
      appBar: AppBar(
        toolbarHeight: 52,
        leadingWidth: 42,
        leading: Padding(
          padding: const EdgeInsets.only(left: 12, top: 11, bottom: 11),
          child: Image.asset(
            'assets/images/logo_icon.png',
            fit: BoxFit.contain,
          ),
        ),
        title: const Text(
          'Samagra',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: AppColors.primaryText,
          ),
        ),
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        foregroundColor: AppColors.primaryText,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_none_rounded, size: 21),
            tooltip: 'Notices',
            onPressed: () => setState(() => _currentIndex = 2),
          ),
          IconButton(
            icon: const Icon(Icons.logout_rounded, size: 20),
            tooltip: 'Sign Out',
            onPressed: () {
              context.read<AuthBloc>().add(LogoutRequestedEvent());
            },
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 18),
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
                const CircleAvatar(
                  radius: 26,
                  backgroundColor: Color(0xFF0875E8),
                  child: Icon(
                    Icons.person_rounded,
                    color: Colors.white,
                    size: 27,
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        accountType,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: Colors.white,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        widget.user.displayName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w500,
                          color: Color(0xFFDBEAFE),
                        ),
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          const Icon(
                            Icons.mail_outline_rounded,
                            size: 13,
                            color: Color(0xFFBFDBFE),
                          ),
                          const SizedBox(width: 5),
                          Expanded(
                            child: Text(
                              email,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 10,
                                color: Color(0xFFDBEAFE),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0875E8),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          role.replaceAll('_', ' '),
                          style: const TextStyle(
                            fontSize: 9,
                            fontWeight: FontWeight.w700,
                            color: Colors.white,
                            letterSpacing: 0.3,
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
          _buildAdminProfileCard(
            title: 'Account Information',
            headingIcon: Icons.person_outline_rounded,
            children: [
              _buildAdminProfileInfoRow(
                icon: Icons.admin_panel_settings_outlined,
                iconColor: const Color(0xFF0875E8),
                iconBackground: const Color(0xFFEDF5FF),
                label: 'Role',
                value: role,
              ),
              _buildAdminProfileInfoRow(
                icon: Icons.mail_outline_rounded,
                iconColor: const Color(0xFF0E9F6E),
                iconBackground: const Color(0xFFEBFAF2),
                label: 'Email',
                value: email,
              ),
              _buildAdminProfileInfoRow(
                icon: Icons.apartment_rounded,
                iconColor: const Color(0xFF805AD5),
                iconBackground: const Color(0xFFF3EEFF),
                label: 'Account Type',
                value: accountType,
                isLast: true,
              ),
            ],
          ),
          const SizedBox(height: 12),
          _buildAdminProfileCard(
            title: 'Account Security',
            headingIcon: Icons.lock_outline_rounded,
            children: [
              const SizedBox(height: 4),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: () {
                    context.read<AuthBloc>().add(LogoutRequestedEvent());
                  },
                  icon: const Icon(Icons.logout_rounded, size: 17),
                  label: const Text(
                    'Logout from App',
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF1688F5),
                    backgroundColor: Colors.white,
                    side: const BorderSide(color: Color(0xFF20B6E8)),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                    padding: const EdgeInsets.symmetric(vertical: 10),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 28),
          const Center(
            child: Text(
              'Powered by Samagra',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w500,
                color: AppColors.secondaryText,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAdminProfileCard({
    required String title,
    required IconData headingIcon,
    required List<Widget> children,
  }) {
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
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(headingIcon, size: 17, color: const Color(0xFF0875E8)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryText,
                  ),
                ),
              ),
            ],
          ),
          ...children,
        ],
      ),
    );
  }

  Widget _buildAdminProfileInfoRow({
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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(index: _currentIndex, children: _pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _currentIndex,
        onDestinationSelected: (index) {
          setState(() {
            _currentIndex = index;
          });
        },
        backgroundColor: AppColors.surface,
        indicatorColor: AppColors.primaryAccent.withValues(alpha: 0.15),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(
              Icons.dashboard_rounded,
              color: AppColors.primaryAccent,
            ),
            label: 'Pulse',
          ),
          NavigationDestination(
            icon: Icon(Icons.event_note_outlined),
            selectedIcon: Icon(
              Icons.event_note_rounded,
              color: AppColors.primaryAccent,
            ),
            label: 'Leaves',
          ),
          NavigationDestination(
            icon: Icon(Icons.campaign_outlined),
            selectedIcon: Icon(
              Icons.campaign_rounded,
              color: AppColors.primaryAccent,
            ),
            label: 'Notices',
          ),
          NavigationDestination(
            icon: Icon(Icons.account_circle_outlined),
            selectedIcon: Icon(
              Icons.account_circle_rounded,
              color: AppColors.primaryAccent,
            ),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}

class AdminNoticesView extends StatefulWidget {
  const AdminNoticesView({super.key});

  @override
  State<AdminNoticesView> createState() => _AdminNoticesViewState();
}

class _AdminNoticesViewState extends State<AdminNoticesView> {
  final _adminRepo = AdminRepository();
  final _searchController = TextEditingController();
  late Future<List<AdminNoticeItem>> _noticesFuture;
  String _audienceFilter = 'ALL';

  static const _audienceFilters = [
    _NoticeAudienceFilter(
      label: 'All',
      role: 'ALL',
      icon: Icons.groups_2_outlined,
    ),
    _NoticeAudienceFilter(
      label: 'Students',
      role: 'STUDENT',
      icon: Icons.school_outlined,
    ),
    _NoticeAudienceFilter(
      label: 'Teachers',
      role: 'TEACHER',
      icon: Icons.person_outline_rounded,
    ),
    _NoticeAudienceFilter(
      label: 'Parents',
      role: 'PARENT',
      icon: Icons.family_restroom_outlined,
    ),
  ];

  @override
  void initState() {
    super.initState();
    _loadNotices();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _loadNotices() {
    setState(() {
      _noticesFuture = _adminRepo.fetchNotices();
    });
  }

  List<AdminNoticeItem> _filterNotices(List<AdminNoticeItem> notices) {
    final search = _searchController.text.trim().toLowerCase();
    return notices.where((notice) {
      final matchesSearch =
          search.isEmpty ||
          notice.title.toLowerCase().contains(search) ||
          notice.content.toLowerCase().contains(search);
      final targetRoles = (notice.targetRole ?? 'ALL')
          .trim()
          .toUpperCase()
          .split(RegExp(r'[,;/\s]+'));
      final matchesAudience =
          _audienceFilter == 'ALL' ||
          targetRoles.contains('ALL') ||
          targetRoles.contains(_audienceFilter) ||
          (_audienceFilter == 'STUDENT' && targetRoles.contains('STUDENTS')) ||
          (_audienceFilter == 'TEACHER' && targetRoles.contains('TEACHERS')) ||
          (_audienceFilter == 'PARENT' &&
              (targetRoles.contains('PARENTS') ||
                  targetRoles.contains('GUARDIAN')));
      return matchesSearch && matchesAudience;
    }).toList();
  }

  Widget _buildAudienceChip(_NoticeAudienceFilter filter) {
    final isSelected = _audienceFilter == filter.role;
    return InkWell(
      onTap: () => setState(() => _audienceFilter = filter.role),
      borderRadius: BorderRadius.circular(9),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
        decoration: BoxDecoration(
          gradient: isSelected ? AppColors.indigoGradient : null,
          color: isSelected ? null : Colors.white,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(
            color: isSelected ? AppColors.indigo600 : AppColors.border,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              filter.icon,
              size: 13,
              color: isSelected ? Colors.white : AppColors.secondaryText,
            ),
            const SizedBox(width: 4),
            Text(
              filter.label,
              style: TextStyle(
                fontSize: 10,
                fontWeight: isSelected ? FontWeight.w600 : FontWeight.w500,
                color: isSelected ? Colors.white : AppColors.secondaryText,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSortMenu() {
    return PopupMenuButton<String>(
      tooltip: 'Sort notices',
      position: PopupMenuPosition.under,
      onSelected: (_) {},
      itemBuilder: (context) => const [
        PopupMenuItem<String>(
          value: 'latest',
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Latest',
                  style: TextStyle(fontSize: 12, color: AppColors.primaryText),
                ),
              ),
              Icon(Icons.check_rounded, size: 16, color: AppColors.indigo600),
            ],
          ),
        ),
      ],
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(color: AppColors.indigo200),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.calendar_month_outlined,
              size: 13,
              color: AppColors.indigo600,
            ),
            SizedBox(width: 4),
            Text(
              'Latest',
              style: TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w600,
                color: AppColors.indigo700,
              ),
            ),
            SizedBox(width: 2),
            Icon(
              Icons.keyboard_arrow_down_rounded,
              size: 15,
              color: AppColors.indigo600,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildNoticeCard(AdminNoticeItem notice) {
    late final Color badgeBackground;
    late final Color badgeColor;
    late final Color badgeBorder;

    switch (notice.priority.toUpperCase()) {
      case 'URGENT':
        badgeBackground = const Color(0xFFFEF2F2);
        badgeColor = const Color(0xFFB91C1C);
        badgeBorder = const Color(0xFFFCA5A5);
        break;
      case 'INFO':
        badgeBackground = const Color(0xFFF0FDFA);
        badgeColor = const Color(0xFF0F766E);
        badgeBorder = const Color(0xFF99F6E4);
        break;
      case 'NORMAL':
        badgeBackground = const Color(0xFFEFF6FF);
        badgeColor = const Color(0xFF1D4ED8);
        badgeBorder = const Color(0xFFBFDBFE);
        break;
      default:
        badgeBackground = const Color(0xFFF1F5F9);
        badgeColor = const Color(0xFF475569);
        badgeBorder = const Color(0xFFCBD5E1);
    }

    final publishedAt = notice.publishedAt;
    final publishedDate = publishedAt == null
        ? ''
        : publishedAt.contains('T')
        ? publishedAt.split('T').first
        : publishedAt;
    final audience = notice.targetRole?.trim().isNotEmpty == true
        ? notice.targetRole!.trim().toUpperCase()
        : 'ALL';
    final classDetails = [
      notice.className?.trim(),
      notice.sectionName?.trim(),
    ].whereType<String>().where((value) => value.isNotEmpty).toList();

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: const Color(0xFFE7EDF5)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080D2445),
            blurRadius: 9,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  notice.title,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryText,
                  ),
                ),
              ),
              const SizedBox(width: 7),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: badgeBackground,
                  borderRadius: BorderRadius.circular(5),
                  border: Border.all(color: badgeBorder),
                ),
                child: Text(
                  notice.priority,
                  style: TextStyle(
                    fontSize: 9,
                    fontWeight: FontWeight.w700,
                    color: badgeColor,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              const Padding(
                padding: EdgeInsets.only(top: 1),
                child: Icon(
                  Icons.chevron_right_rounded,
                  size: 18,
                  color: AppColors.secondaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 5),
          Wrap(
            spacing: 10,
            runSpacing: 4,
            children: [
              _buildNoticeMetadata(
                icon: Icons.groups_2_outlined,
                label: 'Audience: $audience',
              ),
              if (publishedDate.isNotEmpty)
                _buildNoticeMetadata(
                  icon: Icons.calendar_today_outlined,
                  label: publishedDate,
                ),
              if (classDetails.isNotEmpty)
                _buildNoticeMetadata(
                  icon: Icons.school_outlined,
                  label: classDetails.join(' • '),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            notice.content,
            style: const TextStyle(
              fontSize: 11,
              height: 1.4,
              color: AppColors.primaryText,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildNoticeMetadata({required IconData icon, required String label}) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 11, color: AppColors.secondaryText),
        const SizedBox(width: 4),
        Text(
          label,
          style: const TextStyle(fontSize: 9, color: AppColors.secondaryText),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.scaffoldBackground,
      appBar: AppBar(
        toolbarHeight: 52,
        leadingWidth: 42,
        leading: Padding(
          padding: const EdgeInsets.only(left: 12, top: 11, bottom: 11),
          child: Image.asset(
            'assets/images/logo_icon.png',
            fit: BoxFit.contain,
          ),
        ),
        title: const Text(
          'Samagra',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: AppColors.primaryText,
          ),
        ),
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        foregroundColor: AppColors.primaryText,
        elevation: 0,
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_none_rounded, size: 21),
            tooltip: 'Notices',
            onPressed: _loadNotices,
          ),
          IconButton(
            icon: const Icon(Icons.logout_rounded, size: 20),
            tooltip: 'Sign Out',
            onPressed: () {
              context.read<AuthBloc>().add(LogoutRequestedEvent());
            },
          ),
        ],
      ),
      body: FutureBuilder<List<AdminNoticeItem>>(
        future: _noticesFuture,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }

          final allNotices = snapshot.data ?? [];
          final notices = _filterNotices(allNotices);

          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 8),
                child: Row(
                  children: [
                    const Expanded(
                      child: Text(
                        'School Circulars & Notices',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: AppColors.primaryText,
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.refresh_rounded, size: 19),
                      tooltip: 'Refresh Notices',
                      onPressed: _loadNotices,
                      visualDensity: VisualDensity.compact,
                    ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14),
                child: SizedBox(
                  height: 36,
                  child: TextField(
                    controller: _searchController,
                    onChanged: (_) => setState(() {}),
                    style: const TextStyle(fontSize: 11),
                    decoration: InputDecoration(
                      hintText: 'Search by title or content...',
                      hintStyle: const TextStyle(
                        fontSize: 11,
                        color: AppColors.secondaryText,
                      ),
                      prefixIcon: const Icon(Icons.search, size: 17),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 0,
                      ),
                      filled: true,
                      fillColor: Colors.white,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(9),
                        borderSide: const BorderSide(color: AppColors.border),
                      ),
                      enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(9),
                        borderSide: const BorderSide(color: AppColors.border),
                      ),
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 9, 14, 8),
                child: Row(
                  children: [
                    Expanded(
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          children: [
                            for (
                              var index = 0;
                              index < _audienceFilters.length;
                              index++
                            ) ...[
                              if (index > 0) const SizedBox(width: 6),
                              _buildAudienceChip(_audienceFilters[index]),
                            ],
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    _buildSortMenu(),
                  ],
                ),
              ),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: () async {
                    _loadNotices();
                    await _noticesFuture;
                  },
                  child: notices.isEmpty
                      ? ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          children: [
                            SizedBox(
                              height: MediaQuery.of(context).size.height * 0.35,
                              child: Center(
                                child: Padding(
                                  padding: const EdgeInsets.all(24),
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        Icons.campaign_rounded,
                                        size: 44,
                                        color: AppColors.primaryAccent
                                            .withValues(alpha: 0.5),
                                      ),
                                      const SizedBox(height: 12),
                                      Text(
                                        allNotices.isEmpty
                                            ? 'No Active Circulars'
                                            : 'No notices match your search or audience filter.',
                                        textAlign: TextAlign.center,
                                        style: const TextStyle(
                                          fontSize: 14,
                                          fontWeight: FontWeight.w700,
                                          color: AppColors.primaryText,
                                        ),
                                      ),
                                      if (allNotices.isEmpty) ...[
                                        const SizedBox(height: 8),
                                        const Text(
                                          'Broadcast urgent circulars directly to parents and teachers from the Pulse tab.',
                                          textAlign: TextAlign.center,
                                          style: TextStyle(
                                            fontSize: 11,
                                            color: AppColors.secondaryText,
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ],
                        )
                      : ListView.separated(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: const EdgeInsets.fromLTRB(12, 2, 12, 16),
                          itemCount: notices.length,
                          separatorBuilder: (context, index) =>
                              const SizedBox(height: 8),
                          itemBuilder: (context, index) =>
                              _buildNoticeCard(notices[index]),
                        ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _NoticeAudienceFilter {
  final String label;
  final String role;
  final IconData icon;

  const _NoticeAudienceFilter({
    required this.label,
    required this.role,
    required this.icon,
  });
}
