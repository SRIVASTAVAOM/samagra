import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/dio_client.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_expense_repository.dart';
import '../../repository/management_repository.dart';
import '../views/management_expenses_view.dart';
import 'management_widgets.dart';

String entryCount(dynamic v) => '${count(v)} ${toNum(v) == 1 ? 'entry' : 'entries'}';

/// Amount with paise only when there are any.
String money(dynamic v) {
  final paise = (toNum(v) * 100).round();
  final rest = paise % 100;
  return rest == 0 ? rupees(paise ~/ 100) : '${rupees(paise ~/ 100)}.${rest.toString().padLeft(2, '0')}';
}

List<Map<String, dynamic>> mapList(dynamic v) =>
    ((v as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();

/// Head name, amount and a bar compared with the highest head.
class HeadBar extends StatelessWidget {
  final Map<String, dynamic> head;
  final double max;
  final bool selected;
  final VoidCallback? onTap;
  const HeadBar({super.key, required this.head, required this.max, this.selected = false, this.onTap});

  @override
  Widget build(BuildContext context) {
    final share = max > 0 ? (toNum(head['total']) / max).clamp(0.0, 1.0) : 0.0;
    return Material(
      color: selected ? AppColors.indigo50 : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text('${head['head']}', style: const TextStyle(fontSize: 14, color: AppColors.slate900))),
              const SizedBox(width: 8),
              Text(money(head['total']), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: AppColors.slate900)),
            ]),
            const SizedBox(height: 6),
            LinearProgressIndicator(value: share, minHeight: 10, backgroundColor: AppColors.slate100, color: AppColors.indigo600),
          ]),
        ),
      ),
    );
  }
}

/// Dashboard panel: today's expense, opens the detail. Empty when the module is off for the school.
class ManagementExpenseCard extends StatefulWidget {
  const ManagementExpenseCard({super.key});

  @override
  State<ManagementExpenseCard> createState() => _ManagementExpenseCardState();
}

class _ManagementExpenseCardState extends State<ManagementExpenseCard> {
  late final ManagementExpenseRepository repo;
  Map<String, dynamic>? today;

  @override
  void initState() {
    super.initState();
    repo = ManagementExpenseRepository(dioClient: context.read<DioClient>());
    _load();
  }

  Future<void> _load() async {
    try {
      final t = await repo.today();
      if (mounted) setState(() => today = t);
    } on ManagementApiException {
      // Module off or no connection: the card stays hidden.
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = today;
    if (t == null) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionTitle('Expenses'),
      StatCard(
        label: "Today's expense",
        value: money(t['total']),
        hint: toNum(t['count']) == 0 ? 'Nothing entered yet' : '${entryCount(t['count'])}, tap to see details',
        color: AppColors.indigo700,
        onTap: () async {
          await openManagementExpenses(context, repo);
          if (mounted) _load();
        },
      ),
    ]);
  }
}

Future<void> openManagementExpenses(BuildContext context, ManagementExpenseRepository repo) =>
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ManagementExpensesView(repo: repo)));

/// Shows the evening popup (after 3 PM, once a day; the server decides) over [child].
/// Checks when the app opens, when it comes back to the front, and every 5 minutes.
class ManagementExpensePopup extends StatefulWidget {
  final Widget child;
  const ManagementExpensePopup({super.key, required this.child});

  @override
  State<ManagementExpensePopup> createState() => _ManagementExpensePopupState();
}

class _ManagementExpensePopupState extends State<ManagementExpensePopup> with WidgetsBindingObserver {
  late final ManagementExpenseRepository repo;
  Timer? timer;
  bool busy = false;

  @override
  void initState() {
    super.initState();
    repo = ManagementExpenseRepository(dioClient: context.read<DioClient>());
    WidgetsBinding.instance.addObserver(this);
    timer = Timer.periodic(const Duration(minutes: 5), (_) => _check());
    _check();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _check();
  }

  Future<void> _check() async {
    final state = WidgetsBinding.instance.lifecycleState;
    if (busy || (state != null && state != AppLifecycleState.resumed)) return;
    busy = true;
    try {
      final t = await repo.today();
      if (t['popup'] != true || !mounted) return;
      unawaited(repo.popupSeen());
      final open = await _show(t);
      if (open == true && mounted) await openManagementExpenses(context, repo);
    } on ManagementApiException {
      // Module off or no connection: try again at the next check.
    } finally {
      busy = false;
    }
  }

  Future<bool?> _show(Map<String, dynamic> t) {
    final heads = mapList(t['heads']);
    final max = heads.isEmpty ? 0.0 : toNum(heads.first['total']);
    return showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text("Today's expense"),
        contentPadding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            InkWell(
              onTap: () => Navigator.pop(ctx, true),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Text(money(t['total']), style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w900, color: AppColors.slate900)),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
              child: Text('${entryCount(t['count'])} so far', style: const TextStyle(fontSize: 13, color: AppColors.slate700)),
            ),
            ...heads.take(3).map((x) => HeadBar(head: x, max: max)),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Close')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('See details')),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
