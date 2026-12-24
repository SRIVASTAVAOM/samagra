import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/theme/app_colors.dart';
import '../../auth/bloc/auth_bloc.dart';
import '../../auth/bloc/auth_event.dart';
import '../../auth/models/user_model.dart';
import '../repository/management_repository.dart';
import 'views/management_admins_view.dart';
import 'views/management_dashboard_view.dart';
import 'views/management_fees_view.dart';
import 'views/management_logs_view.dart';
import 'views/management_staff_view.dart';
import 'views/management_students_view.dart';
import 'widgets/management_expense_widgets.dart';
import 'widgets/management_widgets.dart';

/// Home of a MANAGEMENT login: bottom tabs Home / Fees / Students / Staff / Admins / Log,
/// session switcher in the app bar. Uses only /api/v1/management.
class ManagementShell extends StatefulWidget {
  final UserModel user;
  const ManagementShell({super.key, required this.user});

  @override
  State<ManagementShell> createState() => _ManagementShellState();
}

class _ManagementShellState extends State<ManagementShell> {
  late final ManagementRepository repo;
  Map<String, dynamic>? me;
  List<Map<String, dynamic>> sessions = [];
  String sessionId = '';
  String? error;
  int tab = 0;

  /// Students / staff list filter set from a dashboard card.
  String studentStatus = 'ACTIVE';
  String? studentClassId;
  String staffStatus = 'ACTIVE';
  String feesTab = 'collection';

  @override
  void initState() {
    super.initState();
    repo = ManagementRepository(dioClient: context.read<DioClient>());
    _load();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final m = await repo.me();
      final list = ((m['sessions'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final current = list.where((s) => s['is_current'] == true);
      if (!mounted) return;
      setState(() {
        me = m;
        sessions = list;
        sessionId = (current.isNotEmpty ? current.first : (list.isNotEmpty ? list.first : const {}))['id']?.toString() ?? '';
      });
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  bool get feesEnabled => me?['feesEnabled'] != false;

  List<_Tab> get _tabs => [
        const _Tab('Home', Icons.dashboard_outlined),
        if (feesEnabled) const _Tab('Fees', Icons.account_balance_wallet_outlined),
        const _Tab('Students', Icons.school_outlined),
        const _Tab('Staff', Icons.groups_outlined),
        const _Tab('Admins', Icons.admin_panel_settings_outlined),
        const _Tab('Log', Icons.history),
      ];

  void _goTo(String name) {
    final i = _tabs.indexWhere((t) => t.label == name);
    if (i >= 0) setState(() => tab = i);
  }

  /// Called from dashboard cards.
  void openStudents(String status, {String? classId}) {
    setState(() {
      studentStatus = status;
      studentClassId = classId;
    });
    _goTo('Students');
  }

  void openStaff(String status) {
    setState(() => staffStatus = status);
    _goTo('Staff');
  }

  void openFees(String which) {
    setState(() => feesTab = which);
    _goTo('Fees');
  }

  void _logout() {
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Log out?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () {
              Navigator.pop(ctx);
              context.read<AuthBloc>().add(LogoutRequestedEvent());
            },
            child: const Text('Logout'),
          ),
        ],
      ),
    );
  }

  Widget _body() {
    if (error != null) {
      return Padding(padding: const EdgeInsets.all(16), child: ErrorBox(error!, onRetry: _load));
    }
    if (me == null) return const Center(child: CircularProgressIndicator());
    if (sessionId.isEmpty) return const EmptyBox('This school has no session yet');

    final name = _tabs[tab.clamp(0, _tabs.length - 1)].label;
    switch (name) {
      case 'Fees':
        return ManagementFeesView(key: ValueKey('fees-$sessionId-$feesTab'), repo: repo, sessionId: sessionId, initialTab: feesTab);
      case 'Students':
        return ManagementStudentsView(
          key: ValueKey('students-$sessionId-$studentStatus-$studentClassId'),
          repo: repo,
          sessionId: sessionId,
          initialStatus: studentStatus,
          initialClassId: studentClassId,
        );
      case 'Staff':
        return ManagementStaffView(key: ValueKey('staff-$staffStatus'), repo: repo, initialStatus: staffStatus);
      case 'Admins':
        return ManagementAdminsView(repo: repo);
      case 'Log':
        return ManagementLogsView(repo: repo);
      default:
        return ManagementDashboardView(
          key: ValueKey('dash-$sessionId'),
          repo: repo,
          sessionId: sessionId,
          name: me?['full_name']?.toString(),
          feesEnabled: feesEnabled,
          onStudents: openStudents,
          onStaff: openStaff,
          onFees: openFees,
          onAdmins: () => _goTo('Admins'),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final tabs = _tabs;
    final schoolName = me?['school_name']?.toString() ?? widget.user.schoolName ?? 'School';
    return Scaffold(
      backgroundColor: AppColors.slate50,
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        elevation: 0,
        titleSpacing: 12,
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(schoolName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.slate900)),
          const Text('MANAGEMENT',
              style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: AppColors.indigo600)),
        ]),
        actions: [
          if (sessions.isNotEmpty)
            PopupMenuButton<String>(
              tooltip: 'Change session',
              initialValue: sessionId,
              onSelected: (id) => setState(() => sessionId = id),
              itemBuilder: (_) => sessions
                  .map((s) => PopupMenuItem<String>(
                        value: s['id'].toString(),
                        child: Text('${s['label']}${s['is_current'] == true ? ' (current)' : ''}'),
                      ))
                  .toList(),
              child: Container(
                margin: const EdgeInsets.symmetric(vertical: 10),
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(border: Border.all(color: AppColors.slate200), borderRadius: BorderRadius.circular(8)),
                child: Row(children: [
                  Text(
                    sessions.firstWhere((s) => s['id'].toString() == sessionId, orElse: () => sessions.first)['label'].toString(),
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.slate700),
                  ),
                  const Icon(Icons.arrow_drop_down, size: 18, color: AppColors.slate500),
                ]),
              ),
            ),
          IconButton(onPressed: _logout, icon: const Icon(Icons.logout, color: AppColors.error), tooltip: 'Logout'),
        ],
      ),
      body: SafeArea(child: ManagementExpensePopup(child: _body())),
      bottomNavigationBar: me == null
          ? null
          : NavigationBar(
              selectedIndex: tab.clamp(0, tabs.length - 1),
              onDestinationSelected: (i) => setState(() => tab = i),
              height: 64,
              labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
              destinations: tabs.map((t) => NavigationDestination(icon: Icon(t.icon), label: t.label)).toList(),
            ),
    );
  }
}

class _Tab {
  final String label;
  final IconData icon;
  const _Tab(this.label, this.icon);
}
