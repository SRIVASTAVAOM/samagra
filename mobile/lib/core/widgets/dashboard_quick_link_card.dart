import 'package:flutter/material.dart';

class DashboardQuickLinkCard extends StatelessWidget {
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final int colorIndex;

  const DashboardQuickLinkCard({
    super.key,
    required this.label,
    required this.icon,
    required this.onTap,
    required this.colorIndex,
  });

  static const _backgrounds = [
    Color(0xFFEEF5FF),
    Color(0xFFECF8F0),
    Color(0xFFF3EFFF),
    Color(0xFFFFF3E9),
    Color(0xFFFFEFF4),
    Color(0xFFEAF9FC),
  ];

  static const _accents = [
    Color(0xFF1677F2),
    Color(0xFF16A765),
    Color(0xFF8B5CF6),
    Color(0xFFF59E0B),
    Color(0xFFE84D8A),
    Color(0xFF24AFCB),
  ];

  @override
  Widget build(BuildContext context) {
    final paletteIndex = colorIndex % _backgrounds.length;
    final background = _backgrounds[paletteIndex];
    final accent = _accents[paletteIndex];

    return Material(
      color: background,
      borderRadius: BorderRadius.circular(13),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(13),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(13),
            border: Border.all(color: accent.withValues(alpha: 0.08)),
            boxShadow: const [
              BoxShadow(
                color: Color(0x080F172A),
                blurRadius: 6,
                offset: Offset(0, 2),
              ),
            ],
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Container(
                width: 34,
                height: 34,
                decoration: const BoxDecoration(
                  color: Colors.white,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: Icon(icon, size: 19, color: accent),
              ),
              const SizedBox(height: 5),
              Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 10,
                  height: 1.15,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF14233F),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
