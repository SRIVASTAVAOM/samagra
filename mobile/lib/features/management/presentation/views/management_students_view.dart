import 'dart:async';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_widgets.dart';

/// Students of the session by status, with inactive / active.
class ManagementStudentsView extends StatefulWidget {
  final ManagementRepository repo;
  final String sessionId;
  final String initialStatus;
  final String? initialClassId;
  const ManagementStudentsView({
    super.key,
    required this.repo,
    required this.sessionId,
    this.initialStatus = 'ACTIVE',
    this.initialClassId,
  });

  @override
  State<ManagementStudentsView> createState() => _ManagementStudentsViewState();
}

class _ManagementStudentsViewState extends State<ManagementStudentsView> {
  static const _pageSize = 50;
  late String status = widget.initialStatus;
  late String? classId = widget.initialClassId;
  String search = '';
  Timer? _debounce;
  List<Map<String, dynamic>> classes = [];
  List<Map<String, dynamic>> rows = [];
  int total = 0;
  int page = 1;
  bool loading = false;
  String? error;

  @override
  void initState() {
    super.initState();
    widget.repo.classes(widget.sessionId).then((list) {
      if (mounted) setState(() => classes = list.map((e) => Map<String, dynamic>.from(e as Map)).toList());
    }).catchError((Object _) {});
    _load(reset: true);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _load({bool reset = false}) async {
    if (loading) return;
    setState(() {
      loading = true;
      error = null;
      if (reset) page = 1;
    });
    try {
      final d = await widget.repo.students(
        sessionId: widget.sessionId,
        status: status,
        classId: classId,
        search: search.trim(),
        page: page,
        pageSize: _pageSize,
      );
      final list = ((d['rows'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted) return;
      setState(() {
        rows = reset ? list : [...rows, ...list];
        total = toNum(d['total']).round();
      });
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  void _more() {
    setState(() => page += 1);
    _load();
  }

  Future<void> _toggle(Map<String, dynamic> r) async {
    try {
      final msg = await changeStatus(
        context,
        repo: widget.repo,
        path: '/management/students/${r['id']}/status',
        kind: 'Student',
        name: '${r['name']}',
        ref: r['adm_no']?.toString(),
        isActive: r['is_active'] == true,
      );
      if (msg != null && mounted) {
        showSnack(context, msg);
        _load(reset: true);
      }
    } on ManagementApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    }
  }

  String? _exit(Map<String, dynamic> r) {
    switch (r['exit_status']) {
      case 'TC':
        return 'TC';
      case 'LEFT':
        return 'Left';
      case 'PASSED_OUT':
        return 'Passed out';
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: () => _load(reset: true),
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 12, 14, 24), children: [
        ChoiceChips(
          value: status,
          items: const {
            'ACTIVE': 'Active',
            'NEW': 'New admission',
            'TC': 'TC',
            'LEFT': 'Left',
            'INACTIVE': 'Inactive',
            'ALL': 'Sab',
          },
          onChanged: (v) {
            setState(() => status = v);
            _load(reset: true);
          },
        ),
        const SizedBox(height: 8),
        TextField(
          decoration: InputDecoration(
            hintText: 'Naam, admission no. ya father name',
            prefixIcon: const Icon(Icons.search),
            isDense: true,
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: AppColors.slate200)),
          ),
          onChanged: (v) {
            search = v;
            _debounce?.cancel();
            _debounce = Timer(const Duration(milliseconds: 400), () => _load(reset: true));
          },
        ),
        const SizedBox(height: 4),
        DropdownButton<String?>(
          isExpanded: true,
          value: classes.any((c) => c['id'].toString() == classId) ? classId : null,
          hint: const Text('Sab classes'),
          items: [
            const DropdownMenuItem<String?>(value: null, child: Text('Sab classes')),
            ...classes.map((c) => DropdownMenuItem<String?>(value: c['id'].toString(), child: Text('${c['name']}'))),
          ],
          onChanged: (v) {
            setState(() => classId = v);
            _load(reset: true);
          },
        ),
        if (error != null) ErrorBox(error!, onRetry: () => _load(reset: true)),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Text('${count(total)} students', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate700)),
        ),
        if (rows.isEmpty && !loading)
          const ListCard(children: [EmptyBox('Koi student nahi mila')])
        else
          ListCard(
            children: rows.map((r) {
              final active = r['is_active'] == true;
              final exit = _exit(r);
              return Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                        Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate900)),
                        if (r['is_new_admission'] == true && exit == null)
                          const SmallTag('NEW', bg: AppColors.successLight, fg: AppColors.success),
                        if (exit != null) SmallTag(exit, bg: AppColors.warningLight, fg: AppColors.warning),
                      ]),
                      const SizedBox(height: 2),
                      Text(
                        '${r['adm_no']} · ${r['class']}${r['section'] != null ? ' - ${r['section']}' : ''}${r['father_name'] != null ? ' · ${r['father_name']}' : ''}',
                        style: const TextStyle(fontSize: 12, color: AppColors.slate500),
                      ),
                      Text('Admission: ${fmtDate(r['admission_date'])}', style: const TextStyle(fontSize: 11, color: AppColors.slate400)),
                    ]),
                  ),
                  Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    StatusPill(active),
                    TextButton(
                      onPressed: () => _toggle(r),
                      style: TextButton.styleFrom(foregroundColor: active ? AppColors.error : AppColors.success, visualDensity: VisualDensity.compact),
                      child: Text(active ? 'Inactive karo' : 'Active karo', style: const TextStyle(fontSize: 12)),
                    ),
                  ]),
                ]),
              );
            }).toList(),
          ),
        if (loading) const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator())),
        if (!loading && rows.length < total)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: OutlinedButton(onPressed: _more, child: Text('Aur dikhao (${count(total - rows.length)} baaki)')),
          ),
      ]),
    );
  }
}
