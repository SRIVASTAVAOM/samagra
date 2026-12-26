import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_expense_repository.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_expense_widgets.dart';
import '../widgets/management_widgets.dart';

/// Expense ledger: total, head-wise bars (highest first) and every entry. View only.
class ManagementExpensesView extends StatefulWidget {
  final ManagementExpenseRepository repo;
  const ManagementExpensesView({super.key, required this.repo});

  @override
  State<ManagementExpensesView> createState() => _ManagementExpensesViewState();
}

class _ManagementExpensesViewState extends State<ManagementExpensesView> {
  String period = 'today';
  String from = todayIso();
  String to = todayIso();
  int? headId;
  Map<String, dynamic>? data;
  String? error;
  int request = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final mine = ++request;
    setState(() => error = null);
    try {
      final r = await widget.repo.ledger(from, to);
      if (mounted && mine == request) setState(() => data = r);
    } on ManagementApiException catch (e) {
      if (mounted && mine == request) setState(() => error = e.message);
    }
  }

  void _set(String p, String f, String t) {
    setState(() {
      period = p;
      from = f;
      to = t;
      headId = null;
      data = null;
    });
    _load();
  }

  Future<void> _pick(String p) async {
    if (p == 'today') return _set(p, todayIso(), todayIso());
    if (p == 'month') return _set(p, monthStartIso(), todayIso());
    final last = DateTime.parse(todayIso());
    final r = await showDateRangePicker(
      context: context,
      firstDate: DateTime(last.year - 5),
      lastDate: last,
      initialDateRange: DateTimeRange(start: DateTime.parse(from), end: DateTime.parse(to)),
    );
    if (r == null || !mounted) return;
    _set(p, r.start.toIso8601String().substring(0, 10), r.end.toIso8601String().substring(0, 10));
  }

  Future<void> _openBill(String url) async {
    final uri = Uri.tryParse(url);
    if (uri != null && uri.scheme == 'https' && await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    if (mounted) showSnack(context, 'Could not open the bill', error: true);
  }

  Widget _entry(Map<String, dynamic> r) {
    final bill = r['bill_url']?.toString() ?? '';
    final paidTo = r['paid_to']?.toString() ?? '';
    final bus = r['bus_no']?.toString() ?? '';
    const small = TextStyle(fontSize: 12, color: AppColors.slate700);
    return Padding(
      padding: const EdgeInsets.all(12),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(bus.isEmpty ? '${r['head']}' : '${r['head']}, bus $bus',
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: AppColors.slate900)),
            Text('${r['detail']}', style: const TextStyle(fontSize: 13, color: AppColors.slate700)),
            if (paidTo.isNotEmpty) Text('Paid to $paidTo', style: small),
            Text('${fmtDate(r['expense_date'])}, voucher ${r['voucher_no'].toString().padLeft(4, '0')}', style: small),
            if (bill.isNotEmpty)
              TextButton(
                onPressed: () => _openBill(bill),
                style: TextButton.styleFrom(padding: EdgeInsets.zero, alignment: Alignment.centerLeft),
                child: const Text('View bill'),
              ),
          ]),
        ),
        const SizedBox(width: 8),
        Text(money(r['amount']), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: AppColors.slate900)),
      ]),
    );
  }

  List<Widget> _content(Map<String, dynamic> d) {
    final heads = mapList(d['heads']);
    final rows = mapList(d['rows']).where((r) => headId == null || toNum(r['head_id']).round() == headId).toList();
    final max = heads.isEmpty ? 0.0 : toNum(heads.first['total']);
    return [
      const SizedBox(height: 14),
      Text(money(d['total']), style: const TextStyle(fontSize: 32, fontWeight: FontWeight.w900, color: AppColors.slate900)),
      Text('${entryCount(d['count'])}, ${from == to ? fmtDate(from) : '${fmtDate(from)} to ${fmtDate(to)}'}',
          style: const TextStyle(fontSize: 13, color: AppColors.slate700)),
      if (heads.isEmpty) const EmptyBox('No expense in this period'),
      if (heads.isNotEmpty) ...[
        const SectionTitle('Expense ledger by head'),
        ListCard(
          children: heads.map((x) {
            final id = toNum(x['head_id']).round();
            return HeadBar(head: x, max: max, selected: headId == id, onTap: () => setState(() => headId = headId == id ? null : id));
          }).toList(),
        ),
        const Padding(
          padding: EdgeInsets.only(top: 6),
          child: Text('Tap a head to see only its entries.', style: TextStyle(fontSize: 12, color: AppColors.slate700)),
        ),
        SectionTitle(headId == null ? 'All entries' : 'Entries of the chosen head'),
        ListCard(children: rows.map(_entry).toList()),
      ],
    ];
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    return Scaffold(
      backgroundColor: AppColors.slate50,
      appBar: AppBar(title: const Text('Expenses'), backgroundColor: Colors.white, surfaceTintColor: Colors.white),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(padding: const EdgeInsets.fromLTRB(14, 12, 14, 24), children: [
            ChoiceChips(value: period, items: const {'today': 'Today', 'month': 'This month', 'dates': 'Choose dates'}, onChanged: _pick),
            if (error != null) ErrorBox(error!, onRetry: _load),
            if (d == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
            if (d != null) ..._content(d),
          ]),
        ),
      ),
    );
  }
}
