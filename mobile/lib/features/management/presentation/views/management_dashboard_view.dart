import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_expense_widgets.dart';
import '../widgets/management_widgets.dart';

/// Overview of the chosen session: students, staff, admin IDs, fees and class-wise strength.
class ManagementDashboardView extends StatefulWidget {
  final ManagementRepository repo;
  final String sessionId;
  final String? name;
  final bool feesEnabled;
  final void Function(String status, {String? classId}) onStudents;
  final void Function(String status) onStaff;
  final void Function(String tab) onFees;
  final VoidCallback onAdmins;

  const ManagementDashboardView({
    super.key,
    required this.repo,
    required this.sessionId,
    required this.name,
    required this.feesEnabled,
    required this.onStudents,
    required this.onStaff,
    required this.onFees,
    required this.onAdmins,
  });

  @override
  State<ManagementDashboardView> createState() => _ManagementDashboardViewState();
}

class _ManagementDashboardViewState extends State<ManagementDashboardView> {
  Map<String, dynamic>? data;
  List<Map<String, dynamic>> classes = [];
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final results = await Future.wait([
        widget.repo.dashboard(widget.sessionId),
        widget.repo.studentSummary(widget.sessionId),
      ]);
      if (!mounted) return;
      setState(() {
        data = results[0];
        classes = ((results[1]['classes'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      });
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  Map<String, dynamic> _m(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

  @override
  Widget build(BuildContext context) {
    final d = data;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
        children: [
          Text('Welcome${widget.name != null && widget.name!.isNotEmpty ? ', ${widget.name}' : ''}',
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: AppColors.slate900)),
          if (d != null)
            Text('Overview of session ${_m(d['session'])['label'] ?? ''}',
                style: const TextStyle(fontSize: 12, color: AppColors.slate500)),
          if (error != null) ErrorBox(error!, onRetry: _load),
          if (d == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
          if (d != null) ..._content(d),
        ],
      ),
    );
  }

  List<Widget> _content(Map<String, dynamic> d) {
    final st = _m(d['students']);
    final sf = _m(d['staff']);
    final ad = _m(d['admins']);
    final fees = d['fees'] == null ? null : _m(d['fees']);
    return [
      ManagementExpenseCard(key: ObjectKey(d)),
      const SectionTitle('Students'),
      StatGrid(children: [
        StatCard(label: 'Strength', value: count(st['strength']), hint: 'Active students', color: AppColors.indigo700, onTap: () => widget.onStudents('ACTIVE')),
        StatCard(label: 'New admission', value: count(st['new_admissions']), color: AppColors.success, onTap: () => widget.onStudents('NEW')),
        StatCard(label: 'TC', value: count(st['tc']), color: AppColors.warning, onTap: () => widget.onStudents('TC')),
        StatCard(label: 'Left / passed out', value: count(st['left_count']), onTap: () => widget.onStudents('LEFT')),
        StatCard(label: 'Inactive', value: count(st['inactive']), color: AppColors.error, onTap: () => widget.onStudents('INACTIVE')),
      ]),
      const SectionTitle('Staff & admin'),
      StatGrid(children: [
        StatCard(label: 'Staff active', value: count(sf['active']), color: AppColors.indigo700, onTap: () => widget.onStaff('ACTIVE')),
        StatCard(label: 'Staff inactive', value: count(sf['inactive']), color: AppColors.error, onTap: () => widget.onStaff('INACTIVE')),
        StatCard(label: 'Admin active', value: count(ad['active']), color: AppColors.success, onTap: widget.onAdmins),
        StatCard(label: 'Admin inactive', value: count(ad['inactive']), color: AppColors.error, onTap: widget.onAdmins),
      ]),
      if (fees != null) ..._fees(fees),
      const SectionTitle('Class-wise strength'),
      _classTable(),
    ];
  }

  List<Widget> _fees(Map<String, dynamic> f) {
    final today = _m(f['today']);
    final month = _m(f['month']);
    final session = _m(f['session']);
    final overdue = _m(f['overdue']);
    final net = toNum(session['net']);
    final paid = toNum(session['paid']);
    final pct = net > 0 ? (paid / net).clamp(0.0, 1.0) : 0.0;
    return [
      const SectionTitle('Fees'),
      StatGrid(children: [
        StatCard(label: 'Today', value: rupees(today['amount']), hint: '${count(today['receipts'])} receipts', color: AppColors.success, onTap: () => widget.onFees('collection')),
        StatCard(label: 'This month', value: rupees(month['amount']), hint: '${count(month['receipts'])} receipts', color: AppColors.success, onTap: () => widget.onFees('collection')),
        StatCard(label: 'Overdue', value: rupees(overdue['amount']), hint: '${count(overdue['students'])} students', color: AppColors.error, onTap: () => widget.onFees('defaulters')),
        StatCard(label: 'Session balance', value: rupees(session['balance']), hint: '${(pct * 100).round()}% collected', color: AppColors.warning, onTap: () => widget.onFees('dues')),
      ]),
      const SizedBox(height: 8),
      Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.slate200)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 14, runSpacing: 4, children: [
            Text('Fee: ${rupees(net)}', style: const TextStyle(fontSize: 12, color: AppColors.slate700)),
            Text('Collected: ${rupees(paid)}', style: const TextStyle(fontSize: 12, color: AppColors.success)),
            Text('Balance: ${rupees(session['balance'])}', style: const TextStyle(fontSize: 12, color: AppColors.warning)),
          ]),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(value: pct, minHeight: 8, backgroundColor: AppColors.slate100, color: AppColors.success),
          ),
        ]),
      ),
    ];
  }

  Widget _classTable() {
    if (classes.isEmpty) return const ListCard(children: [EmptyBox('No students enrolled in this session')]);
    const head = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.slate500);
    int sum(String k) => classes.fold<int>(0, (a, r) => a + toNum(r[k]).round());
    DataRow row(List<String> cells, {bool bold = false, VoidCallback? onTap}) => DataRow(
          onSelectChanged: onTap == null ? null : (_) => onTap(),
          cells: cells
              .map((c) => DataCell(Text(c, style: TextStyle(fontSize: 13, fontWeight: bold ? FontWeight.w800 : FontWeight.w500))))
              .toList(),
        );
    return Container(
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.slate200)),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: DataTable(
          showCheckboxColumn: false,
          headingRowHeight: 36,
          dataRowMinHeight: 36,
          dataRowMaxHeight: 40,
          columnSpacing: 18,
          columns: const [
            DataColumn(label: Text('Class', style: head)),
            DataColumn(label: Text('Strength', style: head), numeric: true),
            DataColumn(label: Text('Boys', style: head), numeric: true),
            DataColumn(label: Text('Girls', style: head), numeric: true),
            DataColumn(label: Text('New', style: head), numeric: true),
            DataColumn(label: Text('TC', style: head), numeric: true),
            DataColumn(label: Text('Inactive', style: head), numeric: true),
          ],
          rows: [
            ...classes.map((c) => row([
                  '${c['class']}',
                  count(c['strength']),
                  count(c['boys']),
                  count(c['girls']),
                  count(c['new_admissions']),
                  count(c['tc']),
                  count(c['inactive']),
                ], onTap: () => widget.onStudents('ACTIVE', classId: c['class_id']?.toString()))),
            row(['Total', count(sum('strength')), count(sum('boys')), count(sum('girls')), count(sum('new_admissions')), count(sum('tc')), count(sum('inactive'))], bold: true),
          ],
        ),
      ),
    );
  }
}
