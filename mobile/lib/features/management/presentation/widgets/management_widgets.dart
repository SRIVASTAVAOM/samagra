import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../repository/management_repository.dart';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

double toNum(dynamic v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;

/// 1234567 -> 12,34,567 (Indian grouping)
String indianNumber(num value) {
  final neg = value < 0;
  final s = value.abs().round().toString();
  String out;
  if (s.length <= 3) {
    out = s;
  } else {
    final last3 = s.substring(s.length - 3);
    var rest = s.substring(0, s.length - 3);
    final parts = <String>[];
    while (rest.length > 2) {
      parts.insert(0, rest.substring(rest.length - 2));
      rest = rest.substring(0, rest.length - 2);
    }
    if (rest.isNotEmpty) parts.insert(0, rest);
    out = '${parts.join(',')},$last3';
  }
  return neg ? '-$out' : out;
}

String rupees(dynamic v) => '₹${indianNumber(toNum(v))}';
String count(dynamic v) => indianNumber(toNum(v));

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String fmtDate(dynamic v) {
  final s = v?.toString() ?? '';
  if (s.length < 10) return s.isEmpty ? '—' : s;
  final d = DateTime.tryParse(s.substring(0, 10));
  if (d == null) return s;
  return '${d.day.toString().padLeft(2, '0')} ${_months[d.month - 1]} ${d.year}';
}

String fmtDateTime(dynamic v) {
  final d = DateTime.tryParse(v?.toString() ?? '')?.toLocal();
  if (d == null) return '—';
  final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
  final ampm = d.hour < 12 ? 'AM' : 'PM';
  return '${fmtDate(d.toIso8601String())}, $h:${d.minute.toString().padLeft(2, '0')} $ampm';
}

/// Today in India as YYYY-MM-DD.
String todayIso() => DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30)).toIso8601String().substring(0, 10);
String monthStartIso() => '${todayIso().substring(0, 8)}01';

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

class SectionTitle extends StatelessWidget {
  final String text;
  const SectionTitle(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 16, 2, 8),
        child: Text(text.toUpperCase(),
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.6, color: AppColors.slate500)),
      );
}

class StatCard extends StatelessWidget {
  final String label;
  final String value;
  final String? hint;
  final Color color;
  final VoidCallback? onTap;
  const StatCard({super.key, required this.label, required this.value, this.hint, this.color = AppColors.slate900, this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.slate200)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(label.toUpperCase(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: AppColors.slate500)),
              const SizedBox(height: 4),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(value, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: color)),
              ),
              if (hint != null) ...[
                const SizedBox(height: 2),
                Text(hint!, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: AppColors.slate500)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Grid of stat cards, 2 per row on a phone, more on wide screens.
class StatGrid extends StatelessWidget {
  final List<Widget> children;
  const StatGrid({super.key, required this.children});
  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final cols = c.maxWidth >= 900 ? 5 : c.maxWidth >= 600 ? 4 : 2;
      const gap = 8.0;
      final w = (c.maxWidth - gap * (cols - 1)) / cols;
      return Wrap(
        spacing: gap,
        runSpacing: gap,
        children: children.map((e) => SizedBox(width: w, child: e)).toList(),
      );
    });
  }
}

class ChoiceChips extends StatelessWidget {
  final String value;
  final Map<String, String> items; // value -> label
  final ValueChanged<String> onChanged;
  const ChoiceChips({super.key, required this.value, required this.items, required this.onChanged});
  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: items.entries
            .map((e) => Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(e.value),
                    selected: value == e.key,
                    onSelected: (_) => onChanged(e.key),
                    selectedColor: AppColors.indigo600,
                    labelStyle: TextStyle(
                        fontSize: 12, fontWeight: FontWeight.w600, color: value == e.key ? Colors.white : AppColors.slate700),
                    backgroundColor: Colors.white,
                    side: const BorderSide(color: AppColors.slate200),
                    showCheckmark: false,
                  ),
                ))
            .toList(),
      ),
    );
  }
}

class StatusPill extends StatelessWidget {
  final bool active;
  const StatusPill(this.active, {super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
        decoration: BoxDecoration(
            color: active ? AppColors.successLight : AppColors.errorLight, borderRadius: BorderRadius.circular(20)),
        child: Text(active ? 'Active' : 'Inactive',
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: active ? AppColors.success : AppColors.error)),
      );
}

class SmallTag extends StatelessWidget {
  final String text;
  final Color bg;
  final Color fg;
  const SmallTag(this.text, {super.key, this.bg = AppColors.indigo50, this.fg = AppColors.indigo700});
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(left: 6),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(4)),
        child: Text(text, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: fg)),
      );
}

class ErrorBox extends StatelessWidget {
  final String message;
  final VoidCallback? onRetry;
  const ErrorBox(this.message, {super.key, this.onRetry});
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.symmetric(vertical: 8),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
            color: AppColors.errorLight, borderRadius: BorderRadius.circular(10), border: Border.all(color: AppColors.errorBorder)),
        child: Row(children: [
          Expanded(child: Text(message, style: const TextStyle(color: AppColors.error, fontSize: 13))),
          if (onRetry != null) TextButton(onPressed: onRetry, child: const Text('Dobara')),
        ]),
      );
}

class EmptyBox extends StatelessWidget {
  final String text;
  const EmptyBox(this.text, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 40),
        child: Center(child: Text(text, style: const TextStyle(color: AppColors.slate400))),
      );
}

/// White rounded box for lists.
class ListCard extends StatelessWidget {
  final List<Widget> children;
  const ListCard({super.key, required this.children});
  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(
            color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: AppColors.slate200)),
        child: Column(children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const Divider(height: 1, color: AppColors.slate100),
            children[i],
          ],
        ]),
      );
}

// ---------------------------------------------------------------------------
// Inactive / active, with the last-admin warning
// ---------------------------------------------------------------------------

/// Asks for an optional reason, sends the change and, if the server says this is
/// the last active admin, asks once more. Returns a success message, or null if cancelled.
Future<String?> changeStatus(
  BuildContext context, {
  required ManagementRepository repo,
  required String path,
  required String kind, // Student, Staff, Admin ID
  required String name,
  String? ref,
  required bool isActive,
}) async {
  final next = !isActive;
  final reasonCtrl = TextEditingController();
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('$kind ko ${next ? 'active' : 'inactive'} karein?'),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(ref == null || ref.isEmpty ? name : '$name ($ref)', style: const TextStyle(fontWeight: FontWeight.w700)),
        const SizedBox(height: 12),
        TextField(
          controller: reasonCtrl,
          maxLength: 500,
          decoration: const InputDecoration(labelText: 'Reason (optional)', border: OutlineInputBorder()),
        ),
        Text(
          next ? 'Active karte hi yeh login phir se chalne lagega.' : 'Inactive karte hi iska login turant band ho jayega.',
          style: const TextStyle(fontSize: 12, color: AppColors.slate500),
        ),
      ]),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: next ? AppColors.success : AppColors.error),
          onPressed: () => Navigator.pop(ctx, true),
          child: Text(next ? 'Active karo' : 'Inactive karo'),
        ),
      ],
    ),
  );
  final reason = reasonCtrl.text;
  // Dispose after the dialog's closing animation has finished.
  Future<void>.delayed(const Duration(milliseconds: 500), reasonCtrl.dispose);
  if (ok != true || !context.mounted) return null;

  try {
    await repo.setStatus(path, isActive: next, reason: reason);
    return '$name ${next ? 'active' : 'inactive'} ho gaya';
  } on ManagementApiException catch (e) {
    if (!e.isLastAdmin || !context.mounted) rethrow;
    final again = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.warning_amber_rounded, color: AppColors.error, size: 36),
        title: const Text('Aakhri admin!'),
        content: Text('${e.message}\n\nKya phir bhi $name ko inactive karna hai?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Nahi, rehne do')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Haan, phir bhi'),
          ),
        ],
      ),
    );
    if (again != true) return null;
    await repo.setStatus(path, isActive: next, reason: reason, confirmLastAdmin: true);
    return '$name inactive ho gaya';
  }
}

void showSnack(BuildContext context, String text, {bool error = false}) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(
    content: Text(text),
    backgroundColor: error ? AppColors.error : AppColors.success,
    behavior: SnackBarBehavior.floating,
  ));
}
