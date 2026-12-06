import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_endpoints.dart';
import '../../../../core/network/dio_client.dart';
import '../../../../core/theme/app_colors.dart';

class ExamsListView extends StatefulWidget {
  final String userRole; // 'STUDENT', 'TEACHER', 'COORDINATOR'
  final String? classId;
  final String? sectionId;

  const ExamsListView({
    super.key,
    required this.userRole,
    this.classId,
    this.sectionId,
  });

  @override
  State<ExamsListView> createState() => _ExamsListViewState();
}

class _ExamsListViewState extends State<ExamsListView> {
  bool _loading = true;
  String? _error;

  // Teacher state
  String? _sessionId;
  List<dynamic> _classes = [];

  // Student state
  List<dynamic> _studentResults = [];

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final client = context.read<DioClient>();
      if (widget.userRole == 'STUDENT') {
        final res = await client.get(ApiEndpoints.marksMyResults);
        final data = res.data['data'] as Map<String, dynamic>? ?? {};
        setState(() {
          _studentResults = (data['results'] as List<dynamic>?) ?? [];
          _loading = false;
        });
      } else {
        final res = await client.get(ApiEndpoints.marksContext);
        final data = res.data['data'] as Map<String, dynamic>? ?? {};
        setState(() {
          _sessionId = data['sessionId'] as String?;
          _classes = (data['classes'] as List<dynamic>?) ?? [];
          _loading = false;
        });
      }
    } catch (e) {
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: Text(
          widget.userRole == 'STUDENT' ? 'My Exam Results' : 'Exams & Marks Entry',
          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18),
        ),
        backgroundColor: Colors.white,
        foregroundColor: AppColors.primaryText,
        elevation: 0,
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _loadData),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text('Failed to load: $_error', textAlign: TextAlign.center),
                        const SizedBox(height: 12),
                        ElevatedButton(onPressed: _loadData, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : widget.userRole == 'STUDENT'
                  ? _buildStudentResults()
                  : _buildTeacherTests(),
    );
  }

  Widget _buildStudentResults() {
    if (_studentResults.isEmpty) {
      return const Center(
        child: Text(
          'No exam marks published yet.',
          style: TextStyle(color: AppColors.secondaryText, fontSize: 15),
        ),
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: _studentResults.length,
      separatorBuilder: (_, __) => const SizedBox(height: 10),
      itemBuilder: (_, i) {
        final row = _studentResults[i] as Map<String, dynamic>;
        final isAbsent = row['is_absent'] == true;
        final marks = isAbsent ? 'AB' : (row['marks']?.toString() ?? '-');
        return Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: Colors.grey.shade200),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      (row['subject_key'] ?? '').toString().toUpperCase(),
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Test: ${row['test_key'] ?? '-'}',
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: BoxDecoration(
                  color: isAbsent ? Colors.red.shade50 : Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  marks,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: isAbsent ? Colors.red.shade700 : Colors.blue.shade800,
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildTeacherTests() {
    if (_classes.isEmpty || _sessionId == null) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: Text(
            'No exam tests assigned to your classes/subjects yet.',
            textAlign: TextAlign.center,
            style: TextStyle(color: AppColors.secondaryText, fontSize: 15),
          ),
        ),
      );
    }

    final items = <Widget>[];
    for (final c in _classes) {
      final cls = c as Map<String, dynamic>;
      final classId = cls['id'] as String;
      final className = cls['name'] as String;
      final sections = (cls['sections'] as List<dynamic>?) ?? [];
      final terms = (cls['terms'] as List<dynamic>?) ?? [];
      final locked = Set<String>.from((cls['locked'] as List<dynamic>?) ?? []);

      for (final s in sections) {
        final sec = s as Map<String, dynamic>;
        final sectionId = sec['id'] as String;
        final sectionName = sec['name'] as String;
        for (final t in terms) {
          final term = t as Map<String, dynamic>;
          final tests = (term['tests'] as List<dynamic>?) ?? [];
          for (final tst in tests) {
            final test = tst as Map<String, dynamic>;
            final testKey = test['key'] as String;
            final testName = test['name'] as String;
            final isLocked = locked.contains(testKey);
            items.add(
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                child: ListTile(
                  title: Text(
                    '$className ($sectionName) — $testName',
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                  ),
                  subtitle: Text('${term['name']} • Max: ${test['maxMarks']}'),
                  trailing: isLocked
                      ? const Icon(Icons.lock_outline, color: Colors.grey)
                      : const Icon(Icons.edit_note, color: AppColors.primaryAccent),
                  onTap: () => _openMarksSheet(
                    classId: classId,
                    sectionId: sectionId,
                    testKey: testKey,
                    title: '$className ($sectionName) • $testName',
                  ),
                ),
              ),
            );
          }
        }
      }
    }

    return ListView(padding: const EdgeInsets.all(16), children: items);
  }

  void _openMarksSheet({
    required String classId,
    required String sectionId,
    required String testKey,
    required String title,
  }) {
    final client = context.read<DioClient>();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) {
        return FutureBuilder<dynamic>(
          future: client.get(
            ApiEndpoints.marksSheet,
            queryParameters: {
              'sessionId': _sessionId,
              'classId': classId,
              'sectionId': sectionId,
              'testKey': testKey,
            },
          ),
          builder: (ctx, snap) {
            if (snap.connectionState == ConnectionState.waiting) {
              return const SizedBox(height: 260, child: Center(child: CircularProgressIndicator()));
            }
            if (snap.hasError) {
              return SizedBox(height: 220, child: Center(child: Text('Error: ${snap.error}')));
            }
            final data = snap.data?.data['data'] as Map<String, dynamic>? ?? {};
            final subjects = (data['subjects'] as List<dynamic>?) ?? [];
            final students = (data['students'] as List<dynamic>?) ?? [];
            if (subjects.isEmpty) {
              return const SizedBox(height: 180, child: Center(child: Text('No editable subjects for this test.')));
            }

            String selectedSubKey = (subjects.first as Map<String, dynamic>)['key'] as String;
            final controllers = <String, TextEditingController>{};
            final absentMap = <String, bool>{};
            bool saving = false;

            void initControllers(String subKey) {
              for (final st in students) {
                final m = st as Map<String, dynamic>;
                final sid = m['studentId'] as String;
                final marksObj = (m['marks'] as Map<String, dynamic>?) ?? {};
                final cell = marksObj[subKey] as Map<String, dynamic>?;
                controllers[sid]?.dispose();
                controllers[sid] = TextEditingController(
                  text: cell?['marks'] != null ? cell!['marks'].toString() : '',
                );
                absentMap[sid] = cell?['absent'] == true;
              }
            }

            initControllers(selectedSubKey);

            return StatefulBuilder(
              builder: (stCtx, setModalState) {
                return DraggableScrollableSheet(
                  initialChildSize: 0.8,
                  minChildSize: 0.5,
                  maxChildSize: 0.95,
                  expand: false,
                  builder: (_, scrollCtrl) => Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(title, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                            ),
                            IconButton(
                              icon: const Icon(Icons.close),
                              onPressed: () => Navigator.of(sheetCtx).pop(),
                            ),
                          ],
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        child: DropdownButtonFormField<String>(
                          value: selectedSubKey,
                          decoration: const InputDecoration(labelText: 'Subject', border: OutlineInputBorder()),
                          items: subjects.map((s) {
                            final sub = s as Map<String, dynamic>;
                            return DropdownMenuItem<String>(
                              value: sub['key'] as String,
                              child: Text(sub['name'] as String),
                            );
                          }).toList(),
                          onChanged: (val) {
                            if (val != null) {
                              setModalState(() {
                                selectedSubKey = val;
                                initControllers(val);
                              });
                            }
                          },
                        ),
                      ),
                      const Divider(),
                      Expanded(
                        child: ListView.builder(
                          controller: scrollCtrl,
                          itemCount: students.length,
                          itemBuilder: (_, i) {
                            final st = students[i] as Map<String, dynamic>;
                            final sid = st['studentId'] as String;
                            final isAb = absentMap[sid] == true;
                            return ListTile(
                              title: Text(st['name']?.toString() ?? 'Student', style: const TextStyle(fontWeight: FontWeight.w600)),
                              subtitle: Text('Roll: ${st['rollNo'] ?? '-'}'),
                              trailing: SizedBox(
                                width: 140,
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.end,
                                  children: [
                                    SizedBox(
                                      width: 72,
                                      child: TextField(
                                        controller: controllers[sid],
                                        enabled: !isAb,
                                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                        decoration: const InputDecoration(
                                          hintText: 'Marks',
                                          isDense: true,
                                          border: OutlineInputBorder(),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    FilterChip(
                                      label: const Text('AB', style: TextStyle(fontSize: 11)),
                                      selected: isAb,
                                      onSelected: (v) => setModalState(() => absentMap[sid] = v),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.all(16),
                        child: SizedBox(
                          width: double.infinity,
                          child: ElevatedButton(
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primaryAccent,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 14),
                            ),
                            onPressed: saving
                                ? null
                                : () async {
                                    setModalState(() => saving = true);
                                    try {
                                      final entries = students.map((st) {
                                        final sid = (st as Map<String, dynamic>)['studentId'] as String;
                                        final ab = absentMap[sid] == true;
                                        final raw = controllers[sid]?.text.trim() ?? '';
                                        final numVal = raw.isEmpty ? null : double.tryParse(raw);
                                        return {
                                          'studentId': sid,
                                          'subjectKey': selectedSubKey,
                                          'marks': ab ? null : numVal,
                                          'absent': ab,
                                        };
                                      }).toList();
                                      await client.post(
                                        ApiEndpoints.marksSheet,
                                        data: {
                                          'sessionId': _sessionId,
                                          'classId': classId,
                                          'sectionId': sectionId,
                                          'testKey': testKey,
                                          'entries': entries,
                                        },
                                      );
                                      if (sheetCtx.mounted) {
                                        Navigator.of(sheetCtx).pop();
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          const SnackBar(content: Text('Marks saved successfully')),
                                        );
                                      }
                                    } catch (e) {
                                      setModalState(() => saving = false);
                                      if (sheetCtx.mounted) {
                                        ScaffoldMessenger.of(context).showSnackBar(
                                          SnackBar(content: Text('Save failed: $e')),
                                        );
                                      }
                                    }
                                  },
                            child: Text(saving ? 'Saving...' : 'Save Marks'),
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            );
          },
        );
      },
    );
  }
}
