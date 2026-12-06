import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/theme/app_colors.dart';
import '../../bloc/student_features_bloc.dart';
import '../../bloc/student_features_event.dart';
import '../../bloc/student_features_state.dart';
import '../../models/student_features_model.dart';

/// Premium Student Fees View with Premium Blue & White Theme
/// Features:
/// - Fee Structure & Dues tab
/// - Fee Receipts tab
/// - Three-column fee summary (Total Dues, Total Paid, Outstanding)
/// - Payment information card
/// - Fee installments & heads with status badges
/// - Refresh functionality
class StudentFeesView extends StatefulWidget {
  const StudentFeesView({super.key});

  @override
  State<StudentFeesView> createState() => _StudentFeesViewState();
}

class _StudentFeesViewState extends State<StudentFeesView> {
  int _activeSubTab = 0; // 0: Fee Structure & Dues, 1: Fee Receipts

  @override
  void initState() {
    super.initState();
    context.read<StudentFeaturesBloc>().add(const LoadStudentFeesEvent());
  }

  void _refreshCurrentTab() {
    if (_activeSubTab == 0) {
      context.read<StudentFeaturesBloc>().add(const LoadStudentFeesEvent());
    } else {
      context.read<StudentFeaturesBloc>().add(const LoadStudentReceiptsEvent());
    }
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: const Color(0xFFF4F8FF), // Very light blue background
      child: Column(
        children: [
          // Fee Navigation Tabs
          _buildTabNavigationBar(),

          // Content Area
          Expanded(
            child: _activeSubTab == 0 ? _buildDuesTab() : _buildReceiptsTab(),
          ),
        ],
      ),
    );
  }

  Widget _buildTabNavigationBar() {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: Color(0xFFE3ECF8))),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final compact = constraints.maxWidth < 680;
          final buttonHeight = compact ? 72.0 : 48.0;
          final structureButton = _buildFeeTabButton(
            title: 'Fee Structure & Dues',
            icon: Icons.receipt_long_outlined,
            isSelected: _activeSubTab == 0,
            vertical: compact,
            height: buttonHeight,
            onTap: () {
              setState(() => _activeSubTab = 0);
              context
                  .read<StudentFeaturesBloc>()
                  .add(const LoadStudentFeesEvent());
            },
          );
          final receiptsButton = _buildFeeTabButton(
            title: 'Fee Receipts',
            icon: Icons.description_outlined,
            isSelected: _activeSubTab == 1,
            height: buttonHeight,
            onTap: () {
              setState(() => _activeSubTab = 1);
              context
                  .read<StudentFeaturesBloc>()
                  .add(const LoadStudentReceiptsEvent());
            },
          );
          if (compact) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                structureButton,
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: receiptsButton),
                    const SizedBox(width: 8),
                    _buildRefreshButton(buttonHeight),
                  ],
                ),
              ],
            );
          }

          return Row(
            children: [
              Expanded(child: structureButton),
              const SizedBox(width: 8),
              Expanded(child: receiptsButton),
              const SizedBox(width: 8),
              _buildRefreshButton(buttonHeight),
            ],
          );
        },
      ),
    );
  }

  Widget _buildRefreshButton(double height) {
    return SizedBox(
      width: 48,
      height: height,
      child: InkWell(
        onTap: _refreshCurrentTab,
        borderRadius: BorderRadius.circular(8),
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: const Color(0xFFE3ECF8), width: 1.5),
          ),
          child: const Icon(
            Icons.refresh_rounded,
            size: 20,
            color: AppColors.primaryAccent,
          ),
        ),
      ),
    );
  }

  Widget _buildFeeTabButton({
    required String title,
    required IconData icon,
    required bool isSelected,
    bool vertical = false,
    required double height,
    required VoidCallback onTap,
  }) {
    final foregroundColor = isSelected ? Colors.white : AppColors.primaryText;
    final iconColor = isSelected ? Colors.white : AppColors.primaryAccent;
    final label = Text(
      title,
      textAlign: TextAlign.center,
      maxLines: vertical ? 2 : 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: foregroundColor,
      ),
    );

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: Container(
        height: height,
        alignment: Alignment.center,
        padding: EdgeInsets.symmetric(
          horizontal: vertical ? 4 : 8,
          vertical: vertical ? 4 : 0,
        ),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(8),
          gradient: isSelected
              ? const LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [Color(0xFF0284C7), Color(0xFF00B4D8)],
                )
              : null,
          color: isSelected ? null : AppColors.surface,
          border: isSelected
              ? null
              : Border.all(color: const Color(0xFFE3ECF8), width: 1.5),
        ),
        child: vertical
            ? Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 18, color: iconColor),
                  const SizedBox(height: 3),
                  label,
                ],
              )
            : Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(icon, size: 18, color: iconColor),
                  const SizedBox(width: 8),
                  Flexible(child: label),
                ],
              ),
      ),
    );
  }

  Widget _buildDuesTab() {
    return BlocBuilder<StudentFeaturesBloc, StudentFeaturesState>(
      builder: (context, state) {
        if (state is StudentFeaturesLoading) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(32.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const CircularProgressIndicator(
                    strokeWidth: 2.5,
                    valueColor:
                        AlwaysStoppedAnimation<Color>(AppColors.primaryAccent),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Loading fee details...',
                    style: TextStyle(
                      fontSize: 13,
                      color: AppColors.secondaryText,
                    ),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is StudentFeaturesError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.error_outline, size: 48, color: AppColors.error),
                  const SizedBox(height: 16),
                  Text(
                    'Failed to Load Fees',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    state.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: AppColors.secondaryText),
                  ),
                  const SizedBox(height: 20),
                  ElevatedButton.icon(
                    onPressed: () {
                      context
                          .read<StudentFeaturesBloc>()
                          .add(const LoadStudentFeesEvent());
                    },
                    icon: const Icon(Icons.refresh, size: 18),
                    label: const Text('Retry'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primaryAccent,
                      foregroundColor: Colors.white,
                    ),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is StudentFeesLoaded) {
          final overview = state.overview;
          final installments = overview.fees; // Fixed: access fees from overview

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              // Fee Summary Card (3 columns)
              _buildFeeSummaryCard(overview),
              const SizedBox(height: 16),

              // Payment Information Card
              _buildPaymentInformationCard(),
              const SizedBox(height: 24),

              // Fee Installments & Heads Heading
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  'Fee Installments & Heads',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryText,
                  ),
                ),
              ),

              // Installment Cards
              if (installments.isEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 48),
                  alignment: Alignment.center,
                  child: Column(
                    children: [
                      Icon(
                        Icons.receipt_long_outlined,
                        size: 48,
                        color: AppColors.secondaryText,
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'No fee installments found',
                        style: TextStyle(
                          fontSize: 14,
                          color: AppColors.primaryText,
                        ),
                      ),
                    ],
                  ),
                )
              else
                ...installments.map((inst) => Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: _buildInstallmentCard(inst),
                    )),

              const SizedBox(height: 20),
            ],
          );
        }

        return const SizedBox.shrink();
      },
    );
  }

  Widget _buildFeeSummaryCard(FeeOverviewModel overview) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE3ECF8)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.04),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
      child: Row(
        children: [
          // Total Dues Column
          Expanded(
            child: Column(
              children: [
                Text(
                  'Total Dues',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.secondaryText,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 10),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    '₹${_formatAmount(overview.totalDues)}',
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF0284C7),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: const Color(0xFFE0F2FE),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.wallet_outlined,
                    size: 24,
                    color: Color(0xFF0284C7),
                  ),
                ),
              ],
            ),
          ),

          // Vertical Divider
          Container(
            width: 1,
            height: 100,
            color: const Color(0xFFE3ECF8),
          ),

          // Total Paid Column
          Expanded(
            child: Column(
              children: [
                Text(
                  'Total Paid',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.secondaryText,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 10),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    '₹${_formatAmount(overview.totalPaid)}',
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFF16A765),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: const Color(0xFFEAF9F0),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.check_circle_outline,
                    size: 24,
                    color: Color(0xFF16A765),
                  ),
                ),
              ],
            ),
          ),

          // Vertical Divider
          Container(
            width: 1,
            height: 100,
            color: const Color(0xFFE3ECF8),
          ),

          // Outstanding Column
          Expanded(
            child: Column(
              children: [
                Text(
                  'Outstanding',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.secondaryText,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 10),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    '₹${_formatAmount(overview.totalOutstanding)}',
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: Color(0xFFE53935),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Icon(
                    Icons.warning_outlined,
                    size: 24,
                    color: Color(0xFFE53935),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildPaymentInformationCard() {
    return Container(
      decoration: BoxDecoration(
        color: const Color(0xFFE0F2FE),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFFBAE6FD)),
      ),
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: AppColors.primaryAccent,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.info_outlined,
              size: 20,
              color: Colors.white,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Online payment gateway is currently deferred.',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: AppColors.primaryAccent,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Fee payments can be made directly at the school accounts counter.',
                  style: TextStyle(
                    fontSize: 12,
                    color: AppColors.primaryAccent,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInstallmentCard(FeeItemModel installment) {
    final status = installment.status;
    final isPaid = status == 'PAID';
    final isOverdue = status == 'OVERDUE';

    // Determine colors based on status
    Color iconBg;
    Color iconColor;
    Color statusBgColor;
    Color statusTextColor;

    if (isPaid) {
      iconBg = const Color(0xFFEAF9F0);
      iconColor = const Color(0xFF16A765);
      statusBgColor = const Color(0xFFEAF9F0);
      statusTextColor = const Color(0xFF16A765);
    } else if (isOverdue) {
      iconBg = const Color(0xFFFEF2F2);
      iconColor = const Color(0xFFE53935);
      statusBgColor = const Color(0xFFFEF2F2);
      statusTextColor = const Color(0xFFE53935);
    } else {
      iconBg = const Color(0xFFFEF3C7);
      iconColor = const Color(0xFFF59E0B);
      statusBgColor = const Color(0xFFFEF3C7);
      statusTextColor = const Color(0xFFF59E0B);
    }

    final amount = Text(
      '₹${_formatAmount(installment.amount)}',
      maxLines: 1,
      style: TextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w700,
        color: AppColors.primaryText,
      ),
    );
    final statusBadge = Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: statusBgColor,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        status,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: statusTextColor,
          letterSpacing: 0.3,
        ),
      ),
    );

    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 520;

        return Container(
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFE3ECF8)),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.04),
                blurRadius: 8,
                offset: const Offset(0, 2),
              ),
            ],
          ),
          padding: const EdgeInsets.all(14),
          child: Row(
            crossAxisAlignment:
                compact ? CrossAxisAlignment.start : CrossAxisAlignment.center,
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: iconBg,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  Icons.description_outlined,
                  size: 24,
                  color: iconColor,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      installment.feeTitle,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: AppColors.primaryText,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 4),
                    if (compact) ...[
                      if (installment.dueDate.isNotEmpty) ...[
                        Row(
                          children: [
                            Icon(
                              Icons.calendar_today_outlined,
                              size: 12,
                              color: AppColors.secondaryText,
                            ),
                            const SizedBox(width: 4),
                            Expanded(
                              child: Text(
                                installment.dueDate,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: AppColors.secondaryText,
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                      ],
                      Row(
                        children: [
                          Icon(
                            Icons.check_circle_outline,
                            size: 12,
                            color: AppColors.secondaryText,
                          ),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              'Paid: ₹${_formatAmount(installment.amountPaid)}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Flexible(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              alignment: Alignment.centerLeft,
                              child: amount,
                            ),
                          ),
                          const SizedBox(width: 8),
                          statusBadge,
                        ],
                      ),
                    ] else
                      Row(
                        children: [
                          if (installment.dueDate.isNotEmpty) ...[
                            Icon(
                              Icons.calendar_today_outlined,
                              size: 12,
                              color: AppColors.secondaryText,
                            ),
                            const SizedBox(width: 4),
                            Flexible(
                              child: Text(
                                installment.dueDate,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: AppColors.secondaryText,
                                ),
                              ),
                            ),
                            const SizedBox(width: 10),
                          ],
                          Icon(
                            Icons.check_circle_outline,
                            size: 12,
                            color: AppColors.secondaryText,
                          ),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              'Paid: ₹${_formatAmount(installment.amountPaid)}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryText,
                              ),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
              if (!compact) ...[
                const SizedBox(width: 10),
                SizedBox(
                  width: 104,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      SizedBox(
                        width: double.infinity,
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerRight,
                          child: amount,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Align(
                        alignment: Alignment.centerRight,
                        child: statusBadge,
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _buildReceiptsTab() {
    return BlocBuilder<StudentFeaturesBloc, StudentFeaturesState>(
      builder: (context, state) {
        if (state is StudentFeaturesLoading) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(32.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const CircularProgressIndicator(
                    strokeWidth: 2.5,
                    valueColor:
                        AlwaysStoppedAnimation<Color>(AppColors.primaryAccent),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'Loading receipts...',
                    style: TextStyle(
                      fontSize: 13,
                      color: AppColors.secondaryText,
                    ),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is StudentFeaturesError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.error_outline, size: 48, color: AppColors.error),
                  const SizedBox(height: 16),
                  Text(
                    'Failed to Load Receipts',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    state.message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 12, color: AppColors.secondaryText),
                  ),
                  const SizedBox(height: 20),
                  ElevatedButton.icon(
                    onPressed: () {
                      context
                          .read<StudentFeaturesBloc>()
                          .add(const LoadStudentReceiptsEvent());
                    },
                    icon: const Icon(Icons.refresh, size: 18),
                    label: const Text('Retry'),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.primaryAccent,
                      foregroundColor: Colors.white,
                    ),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is StudentReceiptsLoaded) {
          final receipts = state.receipts;

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (receipts.isEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 48),
                  alignment: Alignment.center,
                  child: Column(
                    children: [
                      Icon(
                        Icons.description_outlined,
                        size: 48,
                        color: AppColors.secondaryText,
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'No receipts found',
                        style: TextStyle(
                          fontSize: 14,
                          color: AppColors.primaryText,
                        ),
                      ),
                    ],
                  ),
                )
              else
                ...receipts.map((receipt) => Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: _buildReceiptCard(receipt),
                    )),
              const SizedBox(height: 20),
            ],
          );
        }

        return const SizedBox.shrink();
      },
    );
  }

  Widget _buildReceiptCard(FeeReceiptModel receipt) {
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE3ECF8)),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.04),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      padding: const EdgeInsets.all(14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Container(
            width: 48,
            height: 48,
            decoration: BoxDecoration(
              color: const Color(0xFFE0F2FE),
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.receipt_long_outlined,
              size: 24,
              color: Color(0xFF0284C7),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  receipt.receiptNumber,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryText,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  receipt.paymentDate,
                  style: TextStyle(
                    fontSize: 11,
                    color: AppColors.secondaryText,
                  ),
                ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '₹${_formatAmount(receipt.amountPaid)}',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: AppColors.primaryText,
                ),
              ),
              const SizedBox(height: 4),
              GestureDetector(
                onTap: () => _showReceiptDetails(receipt),
                child: Icon(
                  Icons.download_outlined,
                  size: 18,
                  color: AppColors.primaryAccent,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  void _showReceiptDetails(FeeReceiptModel receipt) {
    final summaryText = [
      'SAMAGRA Fee Receipt',
      'Receipt No: ${receipt.receiptNumber}',
      'Date: ${receipt.paymentDate}',
      if ((receipt.feeTitle ?? '').isNotEmpty) 'Fee: ${receipt.feeTitle}',
      'Amount Paid: ₹${_formatAmount(receipt.amountPaid)}',
      'Payment Mode: ${receipt.paymentMode}',
      if (receipt.transactionReference != null &&
          receipt.transactionReference!.isNotEmpty)
        'Reference: ${receipt.transactionReference}',
      if (receipt.remarks != null && receipt.remarks!.isNotEmpty)
        'Remarks: ${receipt.remarks}',
    ].join('\n');

    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Fee Receipt',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primaryText,
                    ),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.of(sheetContext).pop(),
                  ),
                ],
              ),
              const Divider(),
              const SizedBox(height: 8),
              _receiptRow('Receipt No', receipt.receiptNumber),
              _receiptRow('Date', receipt.paymentDate),
              if ((receipt.feeTitle ?? '').isNotEmpty)
                _receiptRow('Fee Head', receipt.feeTitle!),
              _receiptRow('Amount Paid', '₹${_formatAmount(receipt.amountPaid)}'),
              _receiptRow('Mode', receipt.paymentMode),
              if (receipt.transactionReference != null &&
                  receipt.transactionReference!.isNotEmpty)
                _receiptRow('Reference', receipt.transactionReference!),
              if (receipt.remarks != null && receipt.remarks!.isNotEmpty)
                _receiptRow('Remarks', receipt.remarks!),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        await Clipboard.setData(ClipboardData(text: summaryText));
                        if (sheetContext.mounted) {
                          Navigator.of(sheetContext).pop();
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(
                              content: Text('Receipt details copied'),
                            ),
                          );
                        }
                      },
                      icon: const Icon(Icons.copy_outlined, size: 18),
                      label: const Text('Copy'),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: ElevatedButton.icon(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primaryAccent,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: () async {
                        final uri = Uri.parse(
                          'https://samagra-admin.vercel.app/fee-receipt?id=${Uri.encodeComponent(receipt.id)}',
                        );
                        await launchUrl(uri, mode: LaunchMode.externalApplication);
                      },
                      icon: const Icon(Icons.open_in_new, size: 18),
                      label: const Text('View / Print'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _receiptRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 110,
            child: Text(
              label,
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.secondaryText,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.primaryText,
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _formatAmount(dynamic amount) {
    if (amount == null) return '0';
    if (amount is String) {
      return amount;
    }
    if (amount is int) {
      return amount.toString();
    }
    if (amount is double) {
      return amount.toStringAsFixed(0);
    }
    return amount.toString();
  }
}

// Extension for StudentFeaturesBloc events
extension on StudentFeaturesBloc {
  // Events are defined in student_features_event.dart
  // LoadStudentFeesEvent, LoadStudentReceiptsEvent
}
