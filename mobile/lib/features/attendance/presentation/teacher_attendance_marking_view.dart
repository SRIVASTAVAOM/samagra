import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/user_avatar.dart';
import '../../academics/models/student_roster_item.dart';
import '../../academics/repository/academics_repository.dart';
import '../bloc/attendance_bloc.dart';
import '../bloc/attendance_event.dart';
import '../bloc/attendance_state.dart';

class TeacherAttendanceMarkingView extends StatefulWidget {
  final String classId;
  final String sectionId;
  final String className;
  final String sectionName;

  const TeacherAttendanceMarkingView({
    super.key,
    required this.classId,
    required this.sectionId,
    this.className = 'Grade 10',
    this.sectionName = 'Section A',
  });

  @override
  State<TeacherAttendanceMarkingView> createState() =>
      _TeacherAttendanceMarkingViewState();
}

class _TeacherAttendanceMarkingViewState
    extends State<TeacherAttendanceMarkingView> {
  late String _selectedDate;
  List<StudentRosterItem> _students = [];
  Map<String, String> _attendanceMap = {}; // studentId -> 'PRESENT' | 'ABSENT'
  bool _isLoadingRoster = true;
  String? _rosterError;

  @override
  void initState() {
    super.initState();
    _selectedDate = DateTime.now().toIso8601String().split('T')[0];
    _fetchClassData();
  }

  Future<void> _fetchClassData() async {
    setState(() {
      _isLoadingRoster = true;
      _rosterError = null;
    });

    try {
      final academicsRepo = context.read<AcademicsRepository>();
      final students = await academicsRepo.getClassRoster(
        widget.classId,
        widget.sectionId,
      );

      // Default attendance to PRESENT for all students
      final map = <String, String>{};
      for (final s in students) {
        map[s.id] = 'PRESENT';
      }

      setState(() {
        _students = students;
        _attendanceMap = map;
        _isLoadingRoster = false;
      });

      // Load already saved attendance for the date if any
      if (mounted) {
        context.read<AttendanceBloc>().add(
          LoadClassAttendanceEvent(
            classId: widget.classId,
            sectionId: widget.sectionId,
            date: _selectedDate,
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _rosterError = e.toString().replaceAll('Exception: ', '');
          _isLoadingRoster = false;
        });
      }
    }
  }

  Future<void> _selectDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime.tryParse(_selectedDate) ?? now,
      firstDate: DateTime(2025),
      lastDate: DateTime(2027),
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: const ColorScheme.light(
              primary: AppColors.primaryText,
              onPrimary: AppColors.surface,
              surface: AppColors.surface,
              onSurface: AppColors.primaryText,
            ),
          ),
          child: child!,
        );
      },
    );

    if (picked != null) {
      final formatted = picked.toIso8601String().split('T')[0];
      setState(() {
        _selectedDate = formatted;
      });
      if (mounted) {
        context.read<AttendanceBloc>().add(
          LoadClassAttendanceEvent(
            classId: widget.classId,
            sectionId: widget.sectionId,
            date: _selectedDate,
          ),
        );
      }
    }
  }

  String get _formattedSelectedDate {
    final date = DateTime.tryParse(_selectedDate);
    if (date == null) return _selectedDate;
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    return '${date.day} ${months[date.month - 1]} ${date.year}';
  }

  void _markAllPresent() {
    setState(() {
      _attendanceMap = {for (final student in _students) student.id: 'PRESENT'};
    });
  }

  void _submitAttendance() {
    final records = _attendanceMap.entries.map((e) {
      return {'student_id': e.key, 'status': e.value, 'remarks': null};
    }).toList();

    context.read<AttendanceBloc>().add(
      SubmitClassAttendanceEvent(
        classId: widget.classId,
        sectionId: widget.sectionId,
        attendanceDate: _selectedDate,
        records: records,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocListener<AttendanceBloc, AttendanceState>(
      listener: (context, state) {
        if (state is AttendanceSubmittedSuccess) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: AppColors.primaryText,
            ),
          );
        } else if (state is ClassAttendanceLoaded) {
          // Merge existing saved records into our local state map
          setState(() {
            for (final record in state.records) {
              _attendanceMap[record.studentId] = record.status;
            }
          });
        }
      },
      child: Container(
        color: _AttendanceColors.background,
        child: _buildBody(),
      ),
    );
  }

  Widget _buildBody() {
    if (_isLoadingRoster) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32.0),
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
      );
    }

    if (_rosterError != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24.0),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, size: 36, color: AppColors.error),
              const SizedBox(height: 12),
              Text(
                _rosterError!,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 13,
                  color: AppColors.secondaryText,
                ),
              ),
              const SizedBox(height: 16),
              OutlinedButton(
                onPressed: _fetchClassData,
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(color: AppColors.border),
                ),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (_students.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(32.0),
          child: Text(
            'No students enrolled in this section.',
            style: TextStyle(fontSize: 13, color: AppColors.secondaryText),
          ),
        ),
      );
    }

    return CustomScrollView(
      slivers: [
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
          sliver: SliverList(
            delegate: SliverChildListDelegate([
              _buildClassAndDateHeader(),
              const SizedBox(height: 14),
              _buildSummaryCards(),
              const SizedBox(height: 10),
              _buildSaveButton(),
              const SizedBox(height: 10),
              _buildQuickActions(),
              const SizedBox(height: 10),
              _buildInstructionBanner(),
              const SizedBox(height: 10),
            ]),
          ),
        ),
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
          sliver: SliverList(
            delegate: SliverChildBuilderDelegate(
              (context, index) => _buildStudentCard(_students[index], index),
              childCount: _students.length,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildClassAndDateHeader() {
    return Row(
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '${widget.className} - ${widget.sectionName}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: _AttendanceColors.navy,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 3),
              const Text(
                'Homeroom Daily Attendance',
                style: TextStyle(
                  color: _AttendanceColors.secondaryText,
                  fontSize: 11,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 6),
        OutlinedButton(
          key: const Key('attendance_date_picker'),
          onPressed: _selectDate,
          style: OutlinedButton.styleFrom(
            foregroundColor: _AttendanceColors.text,
            backgroundColor: Colors.white,
            side: const BorderSide(color: _AttendanceColors.border),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(9),
            ),
            visualDensity: VisualDensity.compact,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.calendar_month_outlined, size: 14),
              const SizedBox(width: 5),
              Text(
                _formattedSelectedDate,
                style: const TextStyle(
                  fontSize: 10,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(width: 2),
              const Icon(Icons.keyboard_arrow_down, size: 15),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildSummaryCards() {
    final presentCount = _attendanceMap.values
        .where((status) => status == 'PRESENT')
        .length;
    final absentCount = _attendanceMap.values
        .where((status) => status == 'ABSENT')
        .length;

    return Row(
      children: [
        Expanded(
          child: _SummaryCard(
            valueKey: const Key('attendance_total_count'),
            label: 'Total',
            count: _students.length,
            valueColor: _AttendanceColors.navy,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _SummaryCard(
            valueKey: const Key('attendance_present_count'),
            label: 'Present',
            count: presentCount,
            valueColor: _AttendanceColors.present,
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: _SummaryCard(
            valueKey: const Key('attendance_absent_count'),
            label: 'Absent',
            count: absentCount,
            valueColor: _AttendanceColors.absent,
          ),
        ),
      ],
    );
  }

  Widget _buildSaveButton() {
    return Align(
      alignment: Alignment.centerRight,
      child: BlocBuilder<AttendanceBloc, AttendanceState>(
        builder: (context, state) {
          final isSaving = state is AttendanceLoading;
          return ElevatedButton.icon(
            key: const Key('save_class_attendance'),
            onPressed: isSaving || _isLoadingRoster ? null : _submitAttendance,
            icon: isSaving
                ? const SizedBox(
                    width: 15,
                    height: 15,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.save_outlined, size: 15),
            label: Text(isSaving ? 'Saving...' : 'Save Attendance'),
            style: ElevatedButton.styleFrom(
              backgroundColor: _AttendanceColors.primary,
              foregroundColor: Colors.white,
              elevation: 0,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              textStyle: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(9),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildQuickActions() {
    return Row(
      children: [
        Expanded(
          child: OutlinedButton.icon(
            key: const Key('mark_all_present'),
            onPressed: _isLoadingRoster ? null : _markAllPresent,
            icon: const Icon(Icons.how_to_reg_outlined, size: 15),
            label: const Text('Mark All Present'),
            style: OutlinedButton.styleFrom(
              foregroundColor: _AttendanceColors.present,
              backgroundColor: const Color(0xFFF3FCF7),
              side: const BorderSide(color: Color(0xFF8CDBB2)),
              padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 6),
              textStyle: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(9),
              ),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: OutlinedButton.icon(
            key: const Key('clear_class_attendance'),
            onPressed: _isLoadingRoster ? null : _markAllPresent,
            icon: const Icon(Icons.refresh_rounded, size: 15),
            label: const Text('Clear'),
            style: OutlinedButton.styleFrom(
              foregroundColor: _AttendanceColors.text,
              backgroundColor: Colors.white,
              side: const BorderSide(color: _AttendanceColors.border),
              padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 6),
              textStyle: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(9),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildInstructionBanner() {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      decoration: BoxDecoration(
        color: _AttendanceColors.lightBlue,
        borderRadius: BorderRadius.circular(9),
      ),
      child: const Row(
        children: [
          Icon(
            Icons.info_outline_rounded,
            color: _AttendanceColors.primary,
            size: 15,
          ),
          SizedBox(width: 7),
          Expanded(
            child: Text(
              'Tap Present or Absent for each student, then save attendance.',
              style: TextStyle(
                color: _AttendanceColors.secondaryText,
                fontSize: 10,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStudentCard(StudentRosterItem student, int index) {
    final status = _attendanceMap[student.id] ?? 'PRESENT';
    final isPresent = status == 'PRESENT';

    return Container(
      key: Key('student_attendance_${student.id}'),
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: _AttendanceColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080C2B55),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Row(
        children: [
          UserAvatar(
            name: student.fullName.isNotEmpty ? student.fullName : 'Student',
            avatarUrl: student.avatarUrl,
            radius: 16,
            fontSize: 11,
            backgroundColor: index.isEven
                ? const Color(0xFFE5F0FF)
                : const Color(0xFFF1EAFE),
            foregroundColor: _AttendanceColors.navy,
            enablePreview: true,
            previewSubtitle: [
              '${widget.className} - ${widget.sectionName}',
              if (student.rollNumber != null &&
                  student.rollNumber!.trim().isNotEmpty)
                'Roll ${student.rollNumber}',
            ].join(' • '),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  student.fullName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _AttendanceColors.text,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  'Roll No: ${student.rollNumber ?? '—'}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _AttendanceColors.secondaryText,
                    fontSize: 9,
                  ),
                ),
                Text(
                  'Adm ID: ${student.admissionNumber.isEmpty ? '—' : student.admissionNumber}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _AttendanceColors.secondaryText,
                    fontSize: 9,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 6),
          _AttendanceChoiceButton(
            buttonKey: Key('attendance_present_${student.id}'),
            label: 'PRESENT',
            icon: Icons.check_circle,
            selected: isPresent,
            color: _AttendanceColors.present,
            selectedBackground: const Color(0xFFE8F8EF),
            onPressed: () {
              setState(() => _attendanceMap[student.id] = 'PRESENT');
            },
          ),
          const SizedBox(width: 6),
          _AttendanceChoiceButton(
            buttonKey: Key('attendance_absent_${student.id}'),
            label: 'ABSENT',
            icon: Icons.cancel,
            selected: !isPresent,
            color: _AttendanceColors.absent,
            selectedBackground: const Color(0xFFFFEEEE),
            onPressed: () {
              setState(() => _attendanceMap[student.id] = 'ABSENT');
            },
          ),
        ],
      ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  final Key? valueKey;
  final String label;
  final int count;
  final Color valueColor;

  const _SummaryCard({
    this.valueKey,
    required this.label,
    required this.count,
    required this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 54,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: _AttendanceColors.border),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            style: const TextStyle(
              color: _AttendanceColors.secondaryText,
              fontSize: 9,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            '$count',
            key: valueKey,
            style: TextStyle(
              color: valueColor,
              fontSize: 17,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _AttendanceChoiceButton extends StatelessWidget {
  final Key? buttonKey;
  final String label;
  final IconData icon;
  final bool selected;
  final Color color;
  final Color selectedBackground;
  final VoidCallback onPressed;

  const _AttendanceChoiceButton({
    this.buttonKey,
    required this.label,
    required this.icon,
    required this.selected,
    required this.color,
    required this.selectedBackground,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      key: buttonKey,
      width: 62,
      height: 46,
      child: OutlinedButton(
        onPressed: onPressed,
        style: OutlinedButton.styleFrom(
          foregroundColor: color,
          backgroundColor: selected ? selectedBackground : Colors.white,
          side: BorderSide(color: color, width: selected ? 1.2 : 0.8),
          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 3),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 13),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              style: const TextStyle(fontSize: 7, fontWeight: FontWeight.w700),
            ),
          ],
        ),
      ),
    );
  }
}

class _AttendanceColors {
  static const background = Color(0xFFF4F8FF);
  static const primary = Color(0xFF0878F9);
  static const navy = Color(0xFF102A56);
  static const lightBlue = Color(0xFFEAF4FF);
  static const text = Color(0xFF17233C);
  static const secondaryText = Color(0xFF64748B);
  static const present = Color(0xFF16A765);
  static const absent = Color(0xFFEF4444);
  static const border = Color(0xFFDFEAF7);
}
