import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';
import '../widgets/management_widgets.dart';

/// School admin IDs with inactive / active (warning before the last active admin goes off).
class ManagementAdminsView extends StatefulWidget {
  final ManagementRepository repo;
  const ManagementAdminsView({super.key, required this.repo});

  @override
  State<ManagementAdminsView> createState() => _ManagementAdminsViewState();
}

class _ManagementAdminsViewState extends State<ManagementAdminsView> {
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
      final list = await widget.repo.admins();
      if (mounted) setState(() => rows = list.map((e) => Map<String, dynamic>.from(e as Map)).toList());
    } on ManagementApiException catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  Future<void> _toggle(Map<String, dynamic> r) async {
    try {
      final msg = await changeStatus(
        context,
        repo: widget.repo,
        path: '/management/admins/${r['id']}/status',
        kind: 'Admin ID',
        name: '${r['name']}',
        ref: r['identifier']?.toString(),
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
    final list = rows;
    final activeCount = (list ?? []).where((r) => r['is_active'] == true).length;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(padding: const EdgeInsets.fromLTRB(14, 12, 14, 24), children: [
        const Text('Admin IDs', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: AppColors.slate900)),
        const Text('Making an admin inactive stops their login immediately.', style: TextStyle(fontSize: 12, color: AppColors.slate500)),
        if (list != null && activeCount <= 1)
          Container(
            margin: const EdgeInsets.only(top: 10),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: AppColors.warningLight, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.warningBorder)),
            child: Text('The school has only $activeCount active admin. You will see a warning before making it inactive.',
                style: const TextStyle(fontSize: 12, color: AppColors.warning)),
          ),
        if (error != null) ErrorBox(error!, onRetry: _load),
        const SizedBox(height: 10),
        if (list == null && error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        if (list != null)
          list.isEmpty
              ? const ListCard(children: [EmptyBox('No admin IDs')])
              : ListCard(
                  children: list.map((r) {
                    final active = r['is_active'] == true;
                    final full = r['full_access'] == true;
                    return Padding(
                      padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
                              Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.slate900)),
                              full ? const SmallTag('Full access') : const SmallTag('Limited', bg: AppColors.slate100, fg: AppColors.slate600),
                            ]),
                            Text('${r['identifier']}${r['designation'] != null ? ' · ${r['designation']}' : ''}',
                                style: const TextStyle(fontSize: 12, color: AppColors.slate500)),
                          ]),
                        ),
                        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                          StatusPill(active),
                          TextButton(
                            onPressed: () => _toggle(r),
                            style: TextButton.styleFrom(foregroundColor: active ? AppColors.error : AppColors.success, visualDensity: VisualDensity.compact),
                            child: Text(active ? 'Make inactive' : 'Make active', style: const TextStyle(fontSize: 12)),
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
