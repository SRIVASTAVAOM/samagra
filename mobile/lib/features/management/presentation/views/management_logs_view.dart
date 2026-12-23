import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_widgets.dart';

/// Who made which student / staff / admin / management ID inactive or active, and when.
class ManagementLogsView extends StatefulWidget {
  final ManagementRepository repo;
  const ManagementLogsView({super.key, required this.repo});

  @override
  State<ManagementLogsView> createState() => _ManagementLogsViewState();
}

class _ManagementLogsViewState extends State<ManagementLogsView> {
  static const _action = {
    'INACTIVE': 'Inactive kiya',
    'ACTIVE': 'Active kiya',
    'CREATE': 'ID banayi',
    'UPDATE': 'Details badli',
    'PASSWORD_RESET': 'Password reset',
  };
  static const _type = {'STUDENT': 'Student', 'STAFF': 'Staff', 'ADMIN': 'Admin ID', 'MANAGEMENT': 'Management ID'};

  String filter = 'ALL';
  List<Map<String, dynamic>>? rows;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => error = null);
    try {
      final list = await widget.repo.logs(filter == 'ALL' ? null : filter);
      if (mounted) setState(() => rows = list.map((e) => Map<String, dynamic>.from(e as Map)).toList());
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final list = rows;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 12, 14, 24), children: [
        const Text('Activity log', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: AppColors.slate900)),
        const SizedBox(height: 8),
        ChoiceChips(
          value: filter,
          items: const {'ALL': 'Sab', 'STUDENT': 'Students', 'STAFF': 'Staff', 'ADMIN': 'Admin IDs', 'MANAGEMENT': 'Management IDs'},
          onChanged: (v) {
            setState(() => filter = v);
            _load();
          },
        ),
        if (error != null) ErrorBox(error!, onRetry: _load),
        const SizedBox(height: 8),
        if (list == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (list != null)
          list.isEmpty
              ? const ListCard(children: [EmptyBox('Abhi koi entry nahi')])
              : ListCard(
                  children: list.map((r) {
                    final action = r['action']?.toString() ?? '';
                    final off = action == 'INACTIVE';
                    final on = action == 'ACTIVE';
                    final by = r['user_name'] ?? r['user_identifier'] ?? '';
                    return Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 6, runSpacing: 2, children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                            decoration: BoxDecoration(
                              color: off ? AppColors.errorLight : on ? AppColors.successLight : AppColors.slate100,
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(_action[action] ?? action,
                                style: TextStyle(
                                    fontSize: 10,
                                    fontWeight: FontWeight.w700,
                                    color: off ? AppColors.error : on ? AppColors.success : AppColors.slate600)),
                          ),
                          Text(_type[r['target_type']] ?? '${r['target_type']}', style: const TextStyle(fontSize: 11, color: AppColors.slate500)),
                          Text('${r['target_name'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate900)),
                          if (r['target_ref'] != null) Text('(${r['target_ref']})', style: const TextStyle(fontSize: 11, color: AppColors.slate500)),
                        ]),
                        const SizedBox(height: 4),
                        Text(
                          '${fmtDateTime(r['created_at'])} · by $by${r['user_identifier'] != null ? ' (${r['user_identifier']})' : ''}${r['user_role'] == 'SUPER_ADMIN' ? ' · Super Admin' : ''}',
                          style: const TextStyle(fontSize: 11, color: AppColors.slate500),
                        ),
                        if (r['reason'] != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text('Reason: ${r['reason']}', style: const TextStyle(fontSize: 12, fontStyle: FontStyle.italic, color: AppColors.slate600)),
                          ),
                      ]),
                    );
                  }).toList(),
                ),
      ]),
    );
  }
}
