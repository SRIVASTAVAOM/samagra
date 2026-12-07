import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_endpoints.dart';
import '../../../../core/network/dio_client.dart';
import '../../../../core/theme/app_colors.dart';

class TeacherMarksEntryView extends StatefulWidget {
  final String sessionId;
  final String classId;
  final String sectionId;
  final String? subjectId;
  final String testKey;

  const TeacherMarksEntryView({
    super.key,
    required this.sessionId,
    required this.classId,
    required this.sectionId,
    this.subjectId,
    required this.testKey,
  });

  @override
  State<TeacherMarksEntryView> createState() => _TeacherMarksEntryViewState();
}

class _TeacherMarksEntryViewState extends State<TeacherMarksEntryView> {
  final Map<String, TextEditingController> _controllers = {};
  final Map<String, bool> _absent = {};
  final Map<String, String> _savedValues = {};
  Map<String, dynamic>? _sheet;
  String? _selectedSubjectKey;
  String? _error;
  bool _loading = true;
  bool _saving = false;

  List<Map<String, dynamic>> get _students => _asMaps(_sheet?['students']);
  List<Map<String, dynamic>> get _subjects => _asMaps(_sheet?['subjects']);
  List<Map<String, dynamic>> get _statuses => _asMaps(_sheet?['status']);
  Map<String, dynamic> get _test => _asMap(_sheet?['test']);
  bool get _locked => _sheet?['locked'] != null;
  double get _maxMarks => (_test['maxMarks'] as num?)?.toDouble() ?? 0;

  @override
  void initState() {
    super.initState();
    _loadSheet();
  }

  @override
  void dispose() {
    for (final controller in _controllers.values) {
      controller.dispose();
    }
    super.dispose();
  }

  List<Map<String, dynamic>> _asMaps(dynamic value) {
    if (value is! List) return [];
    return value
        .whereType<Map>()
        .map((item) => Map<String, dynamic>.from(item))
        .toList();
  }

  Map<String, dynamic> _asMap(dynamic value) {
    if (value is Map) return Map<String, dynamic>.from(value);
    return {};
  }

  String _cellKey(String studentId, String subjectKey) =>
      '$studentId|$subjectKey';

  String _errorText(Object error) {
    if (error is DioException) {
      final response = error.response?.data;
      if (response is Map && response['error'] != null) {
        return response['error'].toString();
      }
      if (error.message?.isNotEmpty == true) return error.message!;
    }
    return error.toString().replaceFirst('Exception: ', '');
  }

  Future<void> _loadSheet({bool showLoading = true}) async {
    if (showLoading) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final response = await context.read<DioClient>().get(
        ApiEndpoints.marksSheet,
        queryParameters: {
          'sessionId': widget.sessionId,
          'classId': widget.classId,
          'sectionId': widget.sectionId,
          'testKey': widget.testKey,
          if (widget.subjectId != null) 'subjectId': widget.subjectId,
        },
      );
      final payload = response.data;
      if (payload is! Map || payload['data'] is! Map) {
        throw const FormatException('Unexpected Marks Entry sheet response.');
      }
      final sheet = Map<String, dynamic>.from(payload['data'] as Map);
      for (final controller in _controllers.values) {
        controller.dispose();
      }
      _controllers.clear();
      _absent.clear();
      _savedValues.clear();
      final marks = _asMap(sheet['marks']);
      final students = _asMaps(sheet['students']);
      final subjects = _asMaps(sheet['subjects']);
      for (final student in students) {
        final studentId = student['id'].toString();
        final studentMarks = _asMap(marks[studentId]);
        for (final subject in subjects) {
          final subjectKey = subject['key'].toString();
          final key = _cellKey(studentId, subjectKey);
          final saved = studentMarks[subjectKey];
          final absent = saved?.toString().toUpperCase() == 'AB';
          final value = absent || saved == null ? '' : saved.toString();
          _savedValues[key] = absent ? 'AB' : value;
          _absent[key] = absent;
          _controllers[key] = TextEditingController(text: value);
        }
      }
      if (!mounted) return;
      setState(() {
        _sheet = sheet;
        _selectedSubjectKey ??= subjects.isEmpty
            ? null
            : subjects.first['key'].toString();
        if (!subjects.any(
          (subject) => subject['key'].toString() == _selectedSubjectKey,
        )) {
          _selectedSubjectKey = subjects.isEmpty
              ? null
              : subjects.first['key'].toString();
        }
        _loading = false;
        _error = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = _errorText(error);
      });
    }
  }

  bool _hasChanges() {
    for (final entry in _controllers.entries) {
      final current = _absent[entry.key] == true
          ? 'AB'
          : entry.value.text.trim();
      if (current.toUpperCase() !=
          (_savedValues[entry.key] ?? '').toUpperCase()) {
        return true;
      }
    }
    return false;
  }

  Map<String, dynamic>? _subject(String? key) {
    for (final subject in _subjects) {
      if (subject['key'].toString() == key) return subject;
    }
    return null;
  }

  Future<void> _save() async {
    if (_sheet == null || _locked || _saving) return;
    final entries = <Map<String, dynamic>>[];
    for (final student in _students) {
      final studentId = student['id'].toString();
      for (final subject in _subjects) {
        if (subject['editable'] != true) continue;
        final subjectKey = subject['key'].toString();
        final key = _cellKey(studentId, subjectKey);
        final absent = _absent[key] == true;
        final raw = _controllers[key]?.text.trim() ?? '';
        final current = absent ? 'AB' : raw;
        if (current.toUpperCase() == (_savedValues[key] ?? '').toUpperCase()) {
          continue;
        }

        dynamic value;
        if (absent) {
          value = 'AB';
        } else if (raw.isNotEmpty) {
          final marks = double.tryParse(raw);
          final doubled = marks == null ? double.nan : marks * 2;
          if (marks == null ||
              !marks.isFinite ||
              marks < 0 ||
              marks > _maxMarks ||
              doubled != doubled.roundToDouble()) {
            _showMessage(
              '${student['name'] ?? 'Student'} · ${subject['name']}: enter 0–${_maxMarks.toStringAsFixed(0)} in .5 steps, or mark AB.',
              isError: true,
            );
            return;
          }
          value = marks;
        }
        entries.add({
          'studentId': studentId,
          'subjectKey': subjectKey,
          'value': value,
        });
      }
    }
    if (entries.isEmpty) return;

    setState(() => _saving = true);
    try {
      final response = await context.read<DioClient>().put(
        ApiEndpoints.marksSheet,
        data: {
          'sessionId': widget.sessionId,
          'classId': widget.classId,
          'sectionId': widget.sectionId,
          'testKey': widget.testKey,
          if (widget.subjectId != null) 'subjectId': widget.subjectId,
          'entries': entries,
        },
      );
      if (!mounted) return;
      final payload = response.data;
      final result = payload is Map
          ? _asMap(payload['data'])
          : <String, dynamic>{};
      _showMessage('${result['changed'] ?? entries.length} mark(s) saved.');
      await _loadSheet(showLoading: false);
    } catch (error) {
      if (mounted) _showMessage(_errorText(error), isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _showMessage(String message, {bool isError = false}) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: isError ? AppColors.error : AppColors.primaryText,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final selectedSubject = _subject(_selectedSubjectKey);
    final canEdit =
        _sheet?['canEdit'] == true &&
        !_locked &&
        _students.isNotEmpty &&
        selectedSubject?['editable'] == true;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Marks Entry'),
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.primaryText,
      ),
      backgroundColor: AppColors.scaffoldBackground,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(_error!, textAlign: TextAlign.center),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: _loadSheet,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          : _buildSheet(canEdit),
    );
  }

  Widget _buildSheet(bool canEdit) {
    final subjects = _subjects;
    final testName = _test['name']?.toString() ?? 'Test';
    final classLabel = [
      _sheet?['className']?.toString(),
      _sheet?['sectionName']?.toString(),
    ].where((part) => part != null && part.isNotEmpty).join(' ');
    final locked = _locked;

    return Column(
      children: [
        Container(
          width: double.infinity,
          color: AppColors.surface,
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '$classLabel · $testName',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              Text('Maximum: ${_maxMarks.toStringAsFixed(0)}'),
            ],
          ),
        ),
        for (final status in _statuses)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.warningLight,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: AppColors.warningBorder),
            ),
            child: Text(
              status['message']?.toString() ??
                  'Marks cannot be edited in this state.',
            ),
          ),
        if (locked && _statuses.every((status) => status['code'] != 'LOCKED'))
          const Padding(
            padding: EdgeInsets.all(12),
            child: Text(
              'This test is locked. Ask the admin to unlock it before editing marks.',
            ),
          ),
        if (subjects.isNotEmpty)
          Padding(
            padding: const EdgeInsets.all(12),
            child: DropdownButtonFormField<String>(
              initialValue: _selectedSubjectKey,
              decoration: const InputDecoration(
                labelText: 'Subject',
                border: OutlineInputBorder(),
              ),
              items: subjects.map((subject) {
                return DropdownMenuItem<String>(
                  value: subject['key'].toString(),
                  child: Text(subject['name']?.toString() ?? 'Subject'),
                );
              }).toList(),
              onChanged: _locked
                  ? null
                  : (value) => setState(() => _selectedSubjectKey = value),
            ),
          ),
        if (_students.isEmpty)
          const Expanded(
            child: Center(
              child: Text('No active student enrollments in this session.'),
            ),
          )
        else if (subjects.isEmpty)
          const Expanded(
            child: Center(
              child: Text('No subject allocation is available for this test.'),
            ),
          )
        else
          Expanded(
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              itemCount: _students.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final student = _students[index];
                final studentId = student['id'].toString();
                final subjectKey = _selectedSubjectKey ?? '';
                final key = _cellKey(studentId, subjectKey);
                final controller = _controllers[key];
                final absent = _absent[key] == true;
                return Card(
                  child: ListTile(
                    title: Text(student['name']?.toString() ?? 'Student'),
                    subtitle: Text(
                      'Roll: ${student['roll_no']?.toString() ?? '-'}  ·  Adm: ${student['adm_no']?.toString() ?? '-'}',
                    ),
                    trailing: SizedBox(
                      width: 180,
                      child: Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: controller,
                              enabled: canEdit && !absent,
                              keyboardType:
                                  const TextInputType.numberWithOptions(
                                    decimal: true,
                                  ),
                              onChanged: (_) => setState(() {}),
                              decoration: const InputDecoration(
                                labelText: 'Marks',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          FilterChip(
                            label: const Text('AB'),
                            selected: absent,
                            onSelected: canEdit
                                ? (value) => setState(() {
                                    _absent[key] = value;
                                    if (value) controller?.clear();
                                  })
                                : null,
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: canEdit && !_saving && _hasChanges() ? _save : null,
                child: Text(_saving ? 'Saving…' : 'Save Marks'),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
