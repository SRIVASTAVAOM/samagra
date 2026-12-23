import 'dart:async';
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_widgets.dart';

/// Staff list with designation-wise count and inactive / active.
class ManagementStaffView extends StatefulWidget {
  final ManagementRepository repo;
  final String initialStatus;
  const ManagementStaffView({super.key, required this.repo, this.initialStatus = 'ACTIVE'});

  @override
  State<ManagementStaffView> createState() => _ManagementStaffViewState();
}

class _ManagementStaffViewState extends State<ManagementStaffView> {
  late String status = widget.initialStatus;
  String search = '';
  Timer? _debounce;
  Map<String, dynamic>? data;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final d = await widget.repo.staff(status, search.trim());
      if (mounted) setState(() => data = d);
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  Future<void> _toggle(Map<String, dynamic> r) async {
    try {
      final msg = await changeStatus(
        context,
        repo: widget.repo,
        path: '/management/staff/${r['id']}/status',
        kind: 'Staff',
        name: '${r['name']}',
        ref: r['employee_code']?.toString(),
        isActive: r['is_active'] == true,
      );
      if (msg != null && mounted) {
        showSnack(context, msg);
        _load();
      }
    } on ManagementApiException catch (e) {
      if (mounted) showSnack(context, e.message, error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = data;
    final totals = d?['totals'] is Map ? Map<String, dynamic>.from(d!['totals'] as Map) : <String, dynamic>{};
    final byDesignation = ((d?['byDesignation'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    final rows = ((d?['rows'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 12, 14, 24), children: [
        if (d != null) ...[
          StatGrid(children: [
            StatCard(label: 'Active staff', value: count(totals['active']), color: AppColors.indigo700, onTap: () { setState(() => status = 'ACTIVE'); _load(); }),
            StatCard(label: 'Inactive staff', value: count(totals['inactive']), color: AppColors.error, onTap: () { setState(() => status = 'INACTIVE'); _load(); }),
          ]),
          if (byDesignation.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: byDesignation
                  .map((x) => Chip(
                        label: Text('${x['designation']}  ${count(x['count'])}', style: const TextStyle(fontSize: 11)),
                        backgroundColor: Colors.white,
                        side: const BorderSide(color: AppColors.slate200),
                        visualDensity: VisualDensity.compact,
                      ))
                  .toList(),
            ),
          ],
          const SizedBox(height: 10),
        ],
        ChoiceChips(
          value: status,
          items: const {'ACTIVE': 'Active', 'INACTIVE': 'Inactive', 'ALL': 'Sab'},
          onChanged: (v) {
            setState(() => status = v);
            _load();
          },
        ),
        const SizedBox(height: 8),
        TextField(
          decoration: InputDecoration(
            hintText: 'Naam, employee code ya designation',
            prefixIcon: const Icon(Icons.search),
            isDense: true,
            filled: true,
            fillColor: Colors.white,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: AppColors.slate200)),
          ),
          onChanged: (v) {
            search = v;
            _debounce?.cancel();
            _debounce = Timer(const Duration(milliseconds: 400), _load);
          },
        ),
        if (error != null) ErrorBox(error!, onRetry: _load),
        const SizedBox(height: 8),
        if (d == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (d != null)
          rows.isEmpty
              ? const ListCard(children: [EmptyBox('Koi staff nahi mila')])
              : ListCard(
                  children: rows.map((r) {
                    final active = r['is_active'] == true;
                    final sub = [r['employee_code'], r['designation'], r['department']].where((x) => x != null && '$x'.isNotEmpty).join(' · ');
                    return Padding(
                      padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                              Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate900)),
                              if (r['is_admin'] == true) const SmallTag('ADMIN'),
                            ]),
                            if (sub.isNotEmpty) Text(sub, style: const TextStyle(fontSize: 12, color: AppColors.slate500)),
                            Text('Joining: ${fmtDate(r['joining_date'])}', style: const TextStyle(fontSize: 11, color: AppColors.slate400)),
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
      ]),
    );
  }
}
