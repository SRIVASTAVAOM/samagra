import 'package:flutter/material.dart';

class DashboardNoticesEmptyState extends StatelessWidget {
  const DashboardNoticesEmptyState({super.key});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 112,
      width: double.infinity,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Positioned(
            top: 0,
            child: Icon(
              Icons.notifications_active_rounded,
              size: 76,
              color: const Color(0xFF1677F2).withValues(alpha: 0.055),
            ),
          ),
          Positioned(
            top: 12,
            child: SizedBox(
              width: 66,
              height: 52,
              child: Stack(
                children: [
                  Align(
                    alignment: Alignment.bottomLeft,
                    child: Container(
                      width: 44,
                      height: 44,
                      decoration: const BoxDecoration(
                        color: Color(0xFFEAF3FF),
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: const Icon(
                        Icons.notifications_active_rounded,
                        size: 24,
                        color: Color(0xFF1677F2),
                      ),
                    ),
                  ),
                  Positioned(
                    top: 0,
                    right: 0,
                    child: Container(
                      width: 17,
                      height: 17,
                      decoration: const BoxDecoration(
                        color: Color(0xFF1677F2),
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: const Text(
                        '0',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const Positioned(
            bottom: 19,
            child: Text(
              'No new notices or circulars posted',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: Color(0xFF14233F),
              ),
            ),
          ),
          const Positioned(
            bottom: 4,
            child: Text(
              "You're all caught up!",
              style: TextStyle(fontSize: 10, color: Color(0xFF64748B)),
            ),
          ),
        ],
      ),
    );
  }
}
