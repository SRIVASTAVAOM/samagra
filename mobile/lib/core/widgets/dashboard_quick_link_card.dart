import 'package:flutter/material.dart';
import '../theme/app_colors.dart';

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

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 120;
        return Material(
          color: AppColors.scaffoldBackground,
          borderRadius: BorderRadius.circular(14),
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(14),
            child: Container(
              padding: EdgeInsets.symmetric(
                vertical: compact ? 1 : 12,
                horizontal: 4,
              ),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: compact ? 24 : 38,
                    height: compact ? 24 : 38,
                    decoration: BoxDecoration(
                      color: AppColors.indigo50,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: AppColors.indigo100),
                    ),
                    alignment: Alignment.center,
                    child: Icon(
                      icon,
                      size: compact ? 14 : 19,
                      color: AppColors.primaryAccent,
                    ),
                  ),
                  SizedBox(height: compact ? 2 : 6),
                  Text(
                    label,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 11,
                      height: 1.15,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primaryText,
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
