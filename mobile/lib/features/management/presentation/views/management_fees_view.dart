import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_widgets.dart';

/// Fees (view only): collection by date range, class-wise dues, defaulters.
class ManagementFeesView extends StatefulWidget {
  final ManagementRepository repo;
  final String sessionId;
  final String initialTab;
  const ManagementFeesView({super.key, required this.repo, required this.sessionId, this.initialTab = 'collection'});

  @override
  State<ManagementFeesView> createState() => _ManagementFeesViewState();
}

class _ManagementFeesViewState extends State<ManagementFeesView> {
  late String tab = widget.initialTab;
  String? defaulterClassId;

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
        child: ChoiceChips(
          value: tab,
          items: const {'collection': 'Collection', 'dues': 'Dues (class-wise)', 'defaulters': 'Defaulters'},
          onChanged: (v) => setState(() => tab = v),
        ),
      ),
      Expanded(
        child: tab == 'collection'
            ? _CollectionTab(repo: widget.repo)
            : tab == 'dues'
                ? _DuesTab(
                    repo: widget.repo,
                    sessionId: widget.sessionId,
                    onClass: (id) => setState(() {
                      defaulterClassId = id;
                      tab = 'defaulters';
                    }),
                  )
                : _DefaultersTab(
                    key: ValueKey('def-$defaulterClassId'),
                    repo: widget.repo,
                    sessionId: widget.sessionId,
                    initialClassId: defaulterClassId,
                  ),
      ),
    ]);
  }
}

Future<String?> _pickDate(BuildContext context, String current) async {
  final d = await showDatePicker(
    context: context,
    initialDate: DateTime.tryParse(current) ?? DateTime.now(),
    firstDate: DateTime(2015),
    lastDate: DateTime(2100),
  );
  return d?.toIso8601String().substring(0, 10);
}

class _DateButton extends StatelessWidget {
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  const _DateButton({required this.label, required this.value, required this.onChanged});
  @override
  Widget build(BuildContext context) => OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
            backgroundColor: Colors.white, side: const BorderSide(color: AppColors.slate200), foregroundColor: AppColors.slate700),
        onPressed: () async {
          final v = await _pickDate(context, value);
          if (v != null) onChanged(v);
        },
        icon: const Icon(Icons.calendar_today, size: 14),
        label: Text('$label ${fmtDate(value)}', style: const TextStyle(fontSize: 12)),
      );
}

// ---------------------------------------------------------------------------
class _CollectionTab extends StatefulWidget {
  final ManagementRepository repo;
  const _CollectionTab({required this.repo});
  @override
  State<_CollectionTab> createState() => _CollectionTabState();
}

class _CollectionTabState extends State<_CollectionTab> {
  String from = monthStartIso();
  String to = todayIso();
  Map<String, dynamic>? data;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (from.compareTo(to) > 0) {
      setState(() => error = '"From" date "To" se pehle honi chahiye');
      return;
    }
    setState(() => error = null);
    try {
      final d = await widget.repo.collection(from, to);
      if (mounted) setState(() => data = d);
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final days = ((d?['days'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final classes = ((d?['classes'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final total = d?['total'] is Map ? Map<String, dynamic>.from(d!['total'] as Map) : <String, dynamic>{};
    double sum(String k) => days.fold<double>(0, (a, r) => a + toNum(r[k]));

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 6, 14, 24), children: [
        Wrap(spacing: 8, runSpacing: 6, children: [
          _DateButton(label: 'From', value: from, onChanged: (v) { setState(() => from = v); _load(); }),
          _DateButton(label: 'To', value: to, onChanged: (v) { setState(() => to = v); _load(); }),
          TextButton(onPressed: () { setState(() { from = todayIso(); to = todayIso(); }); _load(); }, child: const Text('Aaj')),
          TextButton(onPressed: () { setState(() { from = monthStartIso(); to = todayIso(); }); _load(); }, child: const Text('Is mahine')),
        ]),
        if (error != null) ErrorBox(error!, onRetry: _load),
        if (d == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (d != null) ...[
          const SizedBox(height: 8),
          StatGrid(children: [
            StatCard(label: 'Total', value: rupees(total['total']), hint: '${count(total['receipts'])} receipts', color: AppColors.success),
            StatCard(label: 'Cash', value: rupees(sum('cash'))),
            StatCard(label: 'Cheque / DD', value: rupees(sum('cheque_dd'))),
            StatCard(label: 'UPI / Card / NEFT', value: rupees(sum('upi_card_neft'))),
            StatCard(label: 'Online', value: rupees(sum('online'))),
          ]),
          const SectionTitle('Din-wise'),
          if (days.isEmpty)
            const ListCard(children: [EmptyBox('Is samay mein koi collection nahi')])
          else
            ListCard(
              children: days
                  .map((r) => ListTile(
                        dense: true,
                        title: Text(fmtDate(r['date']), style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(
                          'Cash ${rupees(r['cash'])} · Cheque ${rupees(r['cheque_dd'])} · UPI ${rupees(r['upi_card_neft'])} · Online ${rupees(r['online'])}',
                          style: const TextStyle(fontSize: 11),
                        ),
                        trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text(rupees(r['total']), style: const TextStyle(fontWeight: FontWeight.w800)),
                          Text('${count(r['receipts'])} receipts', style: const TextStyle(fontSize: 10, color: AppColors.slate500)),
                        ]),
                      ))
                  .toList(),
            ),
          const SectionTitle('Class-wise'),
          if (classes.isEmpty)
            const ListCard(children: [EmptyBox('—')])
          else
            ListCard(
              children: classes
                  .map((c) => ListTile(
                        dense: true,
                        title: Text('${c['class']}'),
                        subtitle: Text('${count(c['receipts'])} receipts', style: const TextStyle(fontSize: 11)),
                        trailing: Text(rupees(c['total']), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ))
                  .toList(),
            ),
        ],
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
class _DuesTab extends StatefulWidget {
  final ManagementRepository repo;
  final String sessionId;
  final ValueChanged<String> onClass;
  const _DuesTab({required this.repo, required this.sessionId, required this.onClass});
  @override
  State<_DuesTab> createState() => _DuesTabState();
}

class _DuesTabState extends State<_DuesTab> {
  String asOf = todayIso();
  Map<String, dynamic>? data;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final d = await widget.repo.dues(widget.sessionId, asOf);
      if (mounted) setState(() => data = d);
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final classes = ((d?['classes'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final t = d?['total'] is Map ? Map<String, dynamic>.from(d!['total'] as Map) : <String, dynamic>{};
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 6, 14, 24), children: [
        Align(
          alignment: Alignment.centerLeft,
          child: _DateButton(label: 'Overdue tak:', value: asOf, onChanged: (v) { setState(() => asOf = v); _load(); }),
        ),
        if (error != null) ErrorBox(error!, onRetry: _load),
        if (d == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (d != null) ...[
          const SizedBox(height: 8),
          StatGrid(children: [
            StatCard(label: 'Session fee', value: rupees(t['net']), hint: '${count(t['students'])} students'),
            StatCard(label: 'Collected', value: rupees(t['paid']), color: AppColors.success),
            StatCard(label: 'Baaki', value: rupees(t['balance']), color: AppColors.warning),
            StatCard(label: 'Overdue', value: rupees(t['overdue']), hint: '${count(t['defaulters'])} students', color: AppColors.error),
          ]),
          const SectionTitle('Class-wise (tap karke defaulters dekhein)'),
          if (classes.isEmpty)
            const ListCard(children: [EmptyBox('Is session mein koi fee data nahi')])
          else
            ListCard(
              children: classes
                  .map((c) => ListTile(
                        onTap: () => widget.onClass(c['class_id'].toString()),
                        title: Text('${c['class']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(
                          'Fee ${rupees(c['net'])} · Paid ${rupees(c['paid'])} (${c['paid_percent'] ?? 0}%)\nBaaki ${rupees(c['balance'])} · ${count(c['defaulters'])} defaulters',
                          style: const TextStyle(fontSize: 11),
                        ),
                        isThreeLine: true,
                        trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                          const Text('Overdue', style: TextStyle(fontSize: 10, color: AppColors.slate500)),
                          Text(rupees(c['overdue']), style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.error)),
                        ]),
                      ))
                  .toList(),
            ),
        ],
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
class _DefaultersTab extends StatefulWidget {
  final ManagementRepository repo;
  final String sessionId;
  final String? initialClassId;
  const _DefaultersTab({super.key, required this.repo, required this.sessionId, this.initialClassId});
  @override
  State<_DefaultersTab> createState() => _DefaultersTabState();
}

class _DefaultersTabState extends State<_DefaultersTab> {
  late String? classId = widget.initialClassId;
  String asOf = todayIso();
  List<Map<String, dynamic>> classes = [];
  List<Map<String, dynamic>>? rows;
  String? error;

  @override
  void initState() {
    super.initState();
    widget.repo.classes(widget.sessionId).then((list) {
      if (mounted) setState(() => classes = list.map((e) => Map<String, dynamic>.from(e as Map)).toList());
    }).catchError((Object _) {});
    _load();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final d = await widget.repo.defaulters(widget.sessionId, classId, asOf);
      if (mounted) setState(() => rows = ((d['rows'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList());
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = rows;
    final total = (list ?? []).fold<double>(0, (a, r) => a + toNum(r['overdue']));
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 6, 14, 24), children: [
        Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          DropdownButton<String?>(
            value: classes.any((c) => c['id'].toString() == classId) ? classId : null,
            hint: const Text('Sab classes'),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text('Sab classes')),
              ...classes.map((c) => DropdownMenuItem<String?>(value: c['id'].toString(), child: Text('${c['name']}'))),
            ],
            onChanged: (v) { setState(() => classId = v); _load(); },
          ),
          _DateButton(label: 'Tak:', value: asOf, onChanged: (v) { setState(() => asOf = v); _load(); }),
        ]),
        if (error != null) ErrorBox(error!, onRetry: _load),
        if (list == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (list != null) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Text('${count(list.length)} students · overdue ${rupees(total)}',
                style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate700)),
          ),
          if (list.isEmpty)
            const ListCard(children: [EmptyBox('Koi defaulter nahi')])
          else
            ListCard(
              children: list.map((r) {
                final phone = r['phone']?.toString() ?? '';
                return ListTile(
                  title: Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(
                    '${r['adm_no']} · ${r['class']}${r['section'] != null ? ' - ${r['section']}' : ''}\nMonths: ${r['pending_months'] ?? '—'}',
                    style: const TextStyle(fontSize: 11),
                  ),
                  isThreeLine: true,
                  trailing: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text(rupees(r['overdue']), style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.error)),
                    if (phone.isNotEmpty)
                      InkWell(
                        onTap: () => launchUrl(Uri(scheme: 'tel', path: phone)),
                        child: const Padding(padding: EdgeInsets.only(top: 2), child: Icon(Icons.call, size: 18, color: AppColors.indigo600)),
                      ),
                  ]),
                );
              }).toList(),
            ),
        ],
      ]),
    );
  }
}
