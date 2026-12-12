import 'dart:ui';

import 'package:flutter/material.dart';
import '../theme/app_colors.dart';

class UserAvatar extends StatelessWidget {
  final String name;
  final String? avatarUrl;
  final double radius;
  final Color? backgroundColor;
  final Color? foregroundColor;
  final Gradient? backgroundGradient;
  final BoxBorder? border;
  final List<BoxShadow>? boxShadow;
  final double? fontSize;
  final bool enablePreview;
  final String? previewSubtitle;

  const UserAvatar({
    super.key,
    required this.name,
    this.avatarUrl,
    this.radius = 20,
    this.backgroundColor,
    this.foregroundColor,
    this.backgroundGradient,
    this.border,
    this.boxShadow,
    this.fontSize,
    this.enablePreview = false,
    this.previewSubtitle,
  });

  String get _initials {
    final parts = name
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first[0].toUpperCase();
    return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
  }

  String? get _resolvedUrl {
    final trimmed = avatarUrl?.trim() ?? '';
    if (trimmed.isEmpty) return null;
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    return null;
  }

  void _showPreviewDialog(BuildContext context, String? resolvedUrl) {
    final displayName = name.trim().isNotEmpty ? name.trim() : 'Profile';
    final subtitle = previewSubtitle?.trim() ?? '';

    showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close profile photo preview',
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (dialogContext, _, _) {
        return Material(
          type: MaterialType.transparency,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => Navigator.of(dialogContext).pop(),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
              child: Container(
                width: double.infinity,
                height: double.infinity,
                color: Colors.black.withValues(alpha: 0.55),
                child: SafeArea(
                  child: Stack(
                    children: [
                      Positioned(
                        top: 12,
                        right: 16,
                        child: Material(
                          color: Colors.black.withValues(alpha: 0.35),
                          shape: const CircleBorder(),
                          child: IconButton(
                            onPressed: () => Navigator.of(dialogContext).pop(),
                            icon: const Icon(
                              Icons.close_rounded,
                              color: Colors.white,
                              size: 24,
                            ),
                            tooltip: 'Close',
                          ),
                        ),
                      ),
                      Center(
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 24),
                          child: GestureDetector(
                            onTap: () {},
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Container(
                                  width: 230,
                                  height: 230,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: backgroundGradient == null
                                        ? (backgroundColor ??
                                            const Color(0xFF1E293B))
                                        : null,
                                    gradient: backgroundGradient,
                                    border: Border.all(
                                      color: Colors.white.withValues(alpha: 0.85),
                                      width: 3,
                                    ),
                                    boxShadow: [
                                      BoxShadow(
                                        color: Colors.black.withValues(alpha: 0.35),
                                        blurRadius: 28,
                                        spreadRadius: 2,
                                      ),
                                    ],
                                  ),
                                  child: resolvedUrl != null
                                      ? ClipOval(
                                          child: Image.network(
                                            resolvedUrl,
                                            width: 230,
                                            height: 230,
                                            fit: BoxFit.cover,
                                            errorBuilder: (_, _, _) => Center(
                                              child: Text(
                                                _initials,
                                                style: const TextStyle(
                                                  fontSize: 64,
                                                  fontWeight: FontWeight.w700,
                                                  color: Colors.white,
                                                ),
                                              ),
                                            ),
                                          ),
                                        )
                                      : Center(
                                          child: Text(
                                            _initials,
                                            style: const TextStyle(
                                              fontSize: 64,
                                              fontWeight: FontWeight.w700,
                                              color: Colors.white,
                                            ),
                                          ),
                                        ),
                                ),
                                const SizedBox(height: 18),
                                Text(
                                  displayName,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.white,
                                    letterSpacing: -0.2,
                                  ),
                                ),
                                if (subtitle.isNotEmpty) ...[
                                  const SizedBox(height: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 6,
                                    ),
                                    decoration: BoxDecoration(
                                      color: Colors.white.withValues(alpha: 0.16),
                                      borderRadius: BorderRadius.circular(20),
                                      border: Border.all(
                                        color: Colors.white.withValues(alpha: 0.24),
                                      ),
                                    ),
                                    child: Text(
                                      subtitle,
                                      textAlign: TextAlign.center,
                                      style: const TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w500,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      },
      transitionBuilder: (_, animation, _, child) {
        final curved = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutCubic,
        );
        return FadeTransition(
          opacity: curved,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.92, end: 1.0).animate(curved),
            child: child,
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final size = radius * 2;
    final resolvedUrl = _resolvedUrl;

    final Widget initialsChild = Center(
      child: Text(
        _initials,
        style: TextStyle(
          fontSize: fontSize ?? (radius * 0.7),
          fontWeight: FontWeight.w700,
          color: foregroundColor ??
              (backgroundGradient != null ? Colors.white : AppColors.primaryText),
        ),
      ),
    );

    final avatar = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: backgroundGradient == null
            ? (backgroundColor ?? AppColors.scaffoldBackground)
            : null,
        gradient: backgroundGradient,
        shape: BoxShape.circle,
        border: border,
        boxShadow: boxShadow,
      ),
      child: resolvedUrl != null
          ? ClipOval(
              child: Image.network(
                resolvedUrl,
                width: size,
                height: size,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => initialsChild,
              ),
            )
          : initialsChild,
    );

    if (!enablePreview) return avatar;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () => _showPreviewDialog(context, resolvedUrl),
      child: avatar,
    );
  }
}
