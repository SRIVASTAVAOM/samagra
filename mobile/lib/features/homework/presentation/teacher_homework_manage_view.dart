import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../academics/bloc/academics_bloc.dart';
import '../../academics/bloc/academics_event.dart';
import '../../academics/bloc/academics_state.dart';
import '../../academics/models/subject_model.dart';
import '../bloc/homework_bloc.dart';
import '../models/homework_model.dart';
import '../repository/homework_repository.dart';
import '../../../core/widgets/document_picker_bottom_sheet.dart';

class TeacherHomeworkManageView extends StatefulWidget {
  final String? classId;
  final String? sectionId;
  final String? subjectId;

  const TeacherHomeworkManageView({
    super.key,
    this.classId,
    this.sectionId,
    this.subjectId,
  });

  @override
  State<TeacherHomeworkManageView> createState() => _TeacherHomeworkManageViewState();
}

class _TeacherHomeworkManageViewState extends State<TeacherHomeworkManageView> {
  @override
  void initState() {
    super.initState();
    context.read<HomeworkBloc>().add(const LoadTeacherHomeworkEvent());
    context.read<AcademicsBloc>().add(LoadSubjectsEvent());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Homework Assignments'),
        elevation: 0,
        backgroundColor: Colors.white,
        foregroundColor: Colors.black87,
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: () => context.read<HomeworkBloc>().add(const LoadTeacherHomeworkEvent()),
          ),
        ],
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1.0),
          child: Container(color: Colors.grey.shade200, height: 1.0),
        ),
      ),
      backgroundColor: const Color(0xFFF9FAFB),
      floatingActionButton: FloatingActionButton.extended(
        key: const Key('assign_homework_fab'),
        onPressed: () => _showCreateHomeworkDialog(context),
        backgroundColor: Colors.black87,
        icon: const Icon(Icons.add, color: Colors.white),
        label: const Text('Assign Homework', style: TextStyle(color: Colors.white)),
      ),
      body: BlocConsumer<HomeworkBloc, HomeworkState>(
        listener: (context, state) {
          if (state is HomeworkError) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(content: Text(state.message), backgroundColor: Colors.red.shade700),
            );
          }
        },
        builder: (context, state) {
          if (state is HomeworkLoading) {
            return const Center(child: CircularProgressIndicator(strokeWidth: 2));
          }

          if (state is TeacherHomeworkLoaded) {
            final list = state.homeworkList;
            if (list.isEmpty) {
              return Center(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.assignment_outlined, size: 48, color: Colors.grey.shade400),
                    const SizedBox(height: 12),
                    Text(
                      'No homework assigned yet',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500, color: Colors.grey.shade600),
                    ),
                    const SizedBox(height: 8),
                    const Text('Tap "Assign Homework" to create a new task.'),
                  ],
                ),
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, _) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                return _buildTeacherHomeworkCard(list[index]);
              },
            );
          }

          return Center(
            child: ElevatedButton(
              onPressed: () => context.read<HomeworkBloc>().add(const LoadTeacherHomeworkEvent()),
              child: const Text('Load Assigned Homework'),
            ),
          );
        },
      ),
    );
  }

  Widget _buildTeacherHomeworkCard(HomeworkModel hw) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.grey.shade200),
      ),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.grey.shade100,
                  borderRadius: BorderRadius.circular(4),
                  border: Border.all(color: Colors.grey.shade300),
                ),
                child: Text(
                  '${hw.className ?? "Class"} - ${hw.subjectName ?? "Subject"}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
                ),
              ),
              InkWell(
                onTap: () => _showSubmissionsReport(context, hw),
                borderRadius: BorderRadius.circular(4),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: Colors.blue.shade50,
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: Colors.blue.shade200),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        '${hw.completedCount} / ${hw.totalStudents} Completed',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: Colors.blue.shade800,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Icon(Icons.visibility_outlined, size: 14, color: Colors.blue.shade800),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: Text(
                  hw.title,
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.black87),
                ),
              ),
              IconButton(
                key: Key('edit_hw_${hw.id}'),
                icon: const Icon(Icons.edit_outlined, size: 20, color: Colors.black87),
                tooltip: 'Edit Homework',
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(),
                onPressed: () => _showEditHomeworkDialog(context, hw),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            hw.description,
            style: TextStyle(fontSize: 14, color: Colors.grey.shade700, height: 1.4),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.calendar_today_outlined, size: 14, color: Colors.grey.shade600),
              const SizedBox(width: 4),
              Text(
                'Due: ${hw.dueDate}',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: Colors.grey.shade700),
              ),
              if (hw.hasAttachment) ...[
                const SizedBox(width: 16),
                InkWell(
                  onTap: () async {
                    final targetUrl = (hw.attachmentUrl != null && hw.attachmentUrl!.isNotEmpty)
                        ? hw.attachmentUrl!
                        : hw.s3AttachmentKey;
                    if (targetUrl != null &&
                        (targetUrl.startsWith('http://') ||
                            targetUrl.startsWith('https://'))) {
                      _showAttachmentPreviewDialog(
                          context, targetUrl, hw.attachmentName);
                    } else if (targetUrl != null && targetUrl.isNotEmpty) {
                      try {
                        final res = await context
                            .read<HomeworkRepository>()
                            .getAttachmentDownloadUrl(hw.id);
                        if (!mounted) return;
                        _showAttachmentPreviewDialog(
                            context, res.downloadUrl, res.fileName);
                      } catch (_) {
                        if (!mounted) return;
                        _showAttachmentPreviewDialog(
                            context, targetUrl, hw.attachmentName);
                      }
                    } else {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('No attachment URL available for this assignment'),
                          backgroundColor: Colors.orange,
                        ),
                      );
                    }
                  },
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.attach_file, size: 14, color: Color(0xFF2563EB)),
                      const SizedBox(width: 4),
                      Text(
                        hw.attachmentName ?? 'View Photo',
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 13,
                          color: Color(0xFF2563EB),
                          fontWeight: FontWeight.w600,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  void _showAttachmentPreviewDialog(BuildContext context, String url, String? name) {
    final isPdf = (name ?? url).toLowerCase().endsWith('.pdf');

    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600, maxHeight: 600),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: Colors.grey.shade200)),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        name ?? (isPdf ? 'PDF Document' : 'Homework Attachment Photo'),
                        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close, size: 20),
                      onPressed: () => Navigator.pop(ctx),
                      padding: EdgeInsets.zero,
                      constraints: const BoxConstraints(),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: isPdf
                      ? Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.picture_as_pdf, size: 48, color: Color(0xFFB91C1C)),
                              const SizedBox(height: 12),
                              Text(name ?? 'Homework PDF', style: const TextStyle(fontWeight: FontWeight.w600)),
                              const SizedBox(height: 16),
                              ElevatedButton.icon(
                                onPressed: () async {
                                  try {
                                    final uri = Uri.tryParse(url);
                                    if (uri != null &&
                                        await launchUrl(uri,
                                            mode: LaunchMode.externalApplication)) {
                                      return;
                                    }
                                    await Clipboard.setData(ClipboardData(text: url));
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(
                                          content: Text('Document link copied to clipboard: $url'),
                                          backgroundColor: const Color(0xFF16A34A),
                                          behavior: SnackBarBehavior.floating,
                                        ),
                                      );
                                    }
                                  } catch (e) {
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(
                                          content: Text('Unable to open document: $e'),
                                          backgroundColor: Colors.red,
                                        ),
                                      );
                                    }
                                  }
                                },
                                icon: const Icon(Icons.open_in_browser, size: 16),
                                label: const Text('Open / Copy PDF Link'),
                              ),
                            ],
                          ),
                        )
                      : InteractiveViewer(
                          child: Image.network(
                            url,
                            fit: BoxFit.contain,
                            loadingBuilder: (context, child, progress) {
                              if (progress == null) return child;
                              return const Center(
                                child: Padding(
                                  padding: EdgeInsets.all(24.0),
                                  child: CircularProgressIndicator(strokeWidth: 2),
                                ),
                              );
                            },
                            errorBuilder: (context, error, stackTrace) {
                              return Center(
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const Icon(Icons.broken_image_outlined, size: 48, color: Colors.grey),
                                    const SizedBox(height: 8),
                                    const Text('Unable to load image preview'),
                                    const SizedBox(height: 4),
                                    Text(url, style: const TextStyle(fontSize: 10, color: Colors.grey)),
                                  ],
                                ),
                              );
                            },
                          ),
                        ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showCreateHomeworkDialog(BuildContext context) {
    final academicsBloc = context.read<AcademicsBloc>();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (bottomSheetContext) {
        return Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(bottomSheetContext).viewInsets.bottom,
          ),
          child: BlocProvider.value(
            value: academicsBloc,
            child: _CreateHomeworkSheet(
              classId: widget.classId,
              sectionId: widget.sectionId,
              subjectId: widget.subjectId,
              onSubmitted: (event) {
                context.read<HomeworkBloc>().add(event);
                Navigator.pop(bottomSheetContext);
              },
            ),
          ),
        );
      },
    );
  }

  void _showEditHomeworkDialog(BuildContext context, HomeworkModel hw) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (bottomSheetContext) {
        return Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(bottomSheetContext).viewInsets.bottom,
          ),
          child: _EditHomeworkSheet(
            hw: hw,
            onSubmitted: (event) {
              context.read<HomeworkBloc>().add(event);
              Navigator.pop(bottomSheetContext);
            },
          ),
        );
      },
    );
  }
}

class _EditHomeworkSheet extends StatefulWidget {
  final HomeworkModel hw;
  final void Function(UpdateHomeworkEvent) onSubmitted;

  const _EditHomeworkSheet({
    required this.hw,
    required this.onSubmitted,
  });

  @override
  State<_EditHomeworkSheet> createState() => _EditHomeworkSheetState();
}

class _EditHomeworkSheetState extends State<_EditHomeworkSheet> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _titleController;
  late final TextEditingController _descController;
  late DateTime _dueDate;
  String? _attachedDocumentName;
  String? _attachedDocumentKey;
  bool _clearAttachment = false;

  @override
  void initState() {
    super.initState();
    _titleController = TextEditingController(text: widget.hw.title);
    _descController = TextEditingController(text: widget.hw.description);
    _dueDate = DateTime.tryParse(widget.hw.dueDate) ?? DateTime.now().add(const Duration(days: 2));
    _attachedDocumentName = widget.hw.attachmentName;
    _attachedDocumentKey = widget.hw.s3AttachmentKey;
  }

  @override
  void dispose() {
    _titleController.dispose();
    _descController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(20),
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    'Edit Homework',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  IconButton(
                    icon: const Icon(Icons.close),
                    onPressed: () => Navigator.pop(context),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              TextFormField(
                key: const Key('edit_homework_title_field'),
                controller: _titleController,
                decoration: const InputDecoration(
                  labelText: 'Title *',
                  border: OutlineInputBorder(),
                ),
                validator: (val) => val == null || val.trim().isEmpty ? 'Title is required' : null,
              ),
              const SizedBox(height: 12),
              TextFormField(
                key: const Key('edit_homework_desc_field'),
                controller: _descController,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Instructions / Description *',
                  border: OutlineInputBorder(),
                ),
                validator: (val) => val == null || val.trim().isEmpty ? 'Instructions are required' : null,
              ),
              const SizedBox(height: 12),
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Due Date: ${_dueDate.toLocal().toString().split(' ')[0]}'),
                trailing: OutlinedButton(
                  onPressed: () async {
                    final picked = await showDatePicker(
                      context: context,
                      initialDate: _dueDate,
                      firstDate: DateTime.now().subtract(const Duration(days: 1)),
                      lastDate: DateTime.now().add(const Duration(days: 90)),
                    );
                    if (picked != null) {
                      setState(() => _dueDate = picked);
                    }
                  },
                  child: const Text('Change Date'),
                ),
              ),
              const SizedBox(height: 12),
              // Attachment Section with Camera & Gallery / Device options
              Container(
                width: double.infinity,
                decoration: BoxDecoration(
                  color: const Color(0xFFF8FAFC),
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: Colors.grey.shade300),
                ),
                padding: const EdgeInsets.all(10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Row(
                          children: [
                            Icon(Icons.attach_file, size: 15, color: Colors.black54),
                            SizedBox(width: 4),
                            Text(
                              'Assignment Document / Photo',
                              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                            ),
                          ],
                        ),
                        if (_attachedDocumentName != null)
                          InkWell(
                            onTap: () {
                              setState(() {
                                _attachedDocumentName = null;
                                _attachedDocumentKey = null;
                                _clearAttachment = true;
                              });
                            },
                            child: const Text(
                              'Remove',
                              style: TextStyle(
                                fontSize: 10,
                                color: Colors.red,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (_attachedDocumentName == null) ...[
                      OutlinedButton.icon(
                        key: const Key('edit_hw_attach_btn'),
                        onPressed: () async {
                          final repo = context.read<HomeworkRepository>();
                          final doc = await DocumentPickerBottomSheet.show(
                            context,
                            title: 'Attach Assignment Document',
                            subtitle:
                                'Choose from device storage or take a photo with camera (Max 5 MB)',
                            categoryPrefix: 'homework_doc',
                            onUpload: (bytes, fileName) async {
                              final res = await repo.uploadAttachment(bytes, fileName);
                              return res['fileKey'] as String? ?? res['attachmentUrl'] as String;
                            },
                          );
                          if (doc != null) {
                            setState(() {
                              _attachedDocumentName = doc.name;
                              _attachedDocumentKey = doc.url;
                              _clearAttachment = false;
                            });
                          }
                        },
                        icon: const Icon(Icons.upload_file, size: 14),
                        label: const Text('Attach File / Photo (Camera & Gallery)',
                            style: TextStyle(fontSize: 11)),
                        style: OutlinedButton.styleFrom(
                          side: BorderSide(color: Colors.grey.shade300),
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        ),
                      ),
                    ] else ...[
                      Row(
                        children: [
                          Icon(
                            _attachedDocumentName!.toLowerCase().endsWith('.pdf')
                                ? Icons.picture_as_pdf
                                : Icons.camera_alt_outlined,
                            size: 16,
                            color: _attachedDocumentName!.toLowerCase().endsWith('.pdf')
                                ? const Color(0xFFB91C1C)
                                : const Color(0xFF2563EB),
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              _attachedDocumentName!,
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          TextButton(
                            onPressed: () async {
                              final repo = context.read<HomeworkRepository>();
                              final doc = await DocumentPickerBottomSheet.show(
                                context,
                                title: 'Attach Assignment Document',
                                subtitle:
                                    'Choose from device storage or take a photo with camera (Max 5 MB)',
                                categoryPrefix: 'homework_doc',
                                onUpload: (bytes, fileName) async {
                                  final res = await repo.uploadAttachment(bytes, fileName);
                                  return res['fileKey'] as String? ?? res['attachmentUrl'] as String;
                                },
                              );
                              if (doc != null) {
                                setState(() {
                                  _attachedDocumentName = doc.name;
                                  _attachedDocumentKey = doc.url;
                                  _clearAttachment = false;
                                });
                              }
                            },
                            child: const Text('Change', style: TextStyle(fontSize: 11)),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close, size: 16, color: Colors.grey),
                            tooltip: 'Remove Attachment [x]',
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(),
                            onPressed: () {
                              setState(() {
                                _attachedDocumentName = null;
                                _attachedDocumentKey = null;
                                _clearAttachment = true;
                              });
                            },
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 20),
              ElevatedButton(
                key: const Key('update_homework_btn'),
                onPressed: () {
                  if (_formKey.currentState!.validate()) {
                    widget.onSubmitted(
                      UpdateHomeworkEvent(
                        id: widget.hw.id,
                        title: _titleController.text.trim(),
                        description: _descController.text.trim(),
                        dueDate: _dueDate.toLocal().toString().split(' ')[0],
                        s3AttachmentKey: _attachedDocumentKey,
                        attachmentName: _attachedDocumentName,
                        clearAttachment: _clearAttachment,
                      ),
                    );
                  }
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.black87,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                child: const Text('Save Changes'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CreateHomeworkSheet extends StatefulWidget {
  final String? classId;
  final String? sectionId;
  final String? subjectId;
  final void Function(CreateHomeworkEvent) onSubmitted;

  const _CreateHomeworkSheet({
    this.classId,
    this.sectionId,
    this.subjectId,
    required this.onSubmitted,
  });

  @override
  State<_CreateHomeworkSheet> createState() => _CreateHomeworkSheetState();
}

class _CreateHomeworkSheetState extends State<_CreateHomeworkSheet> {
  final _formKey = GlobalKey<FormState>();
  final _titleController = TextEditingController();
  final _descController = TextEditingController();
  DateTime _dueDate = DateTime.now().add(const Duration(days: 2));
  String? _selectedSubjectId;
  String? _attachedDocumentName;
  String? _attachedDocumentKey;

  @override
  void initState() {
    super.initState();
    _selectedSubjectId = widget.subjectId;
  }

  @override
  void dispose() {
    _titleController.dispose();
    _descController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<AcademicsBloc, AcademicsState>(
      builder: (context, state) {
        List<SubjectModel> subjects = [];
        if (state is SubjectsLoaded) {
          subjects = state.subjects;
          final hasSelected = _selectedSubjectId != null &&
              subjects.any((s) => s.id == _selectedSubjectId);
          if (!hasSelected && subjects.isNotEmpty) {
            final matchesWidgetSubject = widget.subjectId != null &&
                subjects.any((s) => s.id == widget.subjectId);
            if (matchesWidgetSubject) {
              _selectedSubjectId = widget.subjectId;
            } else if (_selectedSubjectId == null) {
              _selectedSubjectId = subjects.first.id;
            }
          }
        }
        final dropdownValue = subjects.any((s) => s.id == _selectedSubjectId)
            ? _selectedSubjectId
            : null;

        return Container(
          padding: const EdgeInsets.all(20),
          child: Form(
            key: _formKey,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text(
                        'Assign New Homework',
                        style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                      ),
                      IconButton(
                        icon: const Icon(Icons.close),
                        onPressed: () => Navigator.pop(context),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (subjects.isNotEmpty)
                    DropdownButtonFormField<String>(
                      key: ValueKey(dropdownValue),
                      initialValue: dropdownValue,
                      decoration: const InputDecoration(
                        labelText: 'Subject',
                        border: OutlineInputBorder(),
                      ),
                      items: subjects.map((s) {
                        return DropdownMenuItem(value: s.id, child: Text(s.name));
                      }).toList(),
                      onChanged: (val) => setState(() => _selectedSubjectId = val),
                    ),
                  const SizedBox(height: 12),
                  TextFormField(
                    key: const Key('homework_title_field'),
                    controller: _titleController,
                    decoration: const InputDecoration(
                      labelText: 'Title *',
                      border: OutlineInputBorder(),
                    ),
                    validator: (val) => val == null || val.trim().isEmpty ? 'Title is required' : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    key: const Key('homework_desc_field'),
                    controller: _descController,
                    maxLines: 3,
                    decoration: const InputDecoration(
                      labelText: 'Instructions / Description *',
                      border: OutlineInputBorder(),
                    ),
                    validator: (val) => val == null || val.trim().isEmpty ? 'Instructions are required' : null,
                  ),
                  const SizedBox(height: 12),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text('Due Date: ${_dueDate.toLocal().toString().split(' ')[0]}'),
                    trailing: OutlinedButton(
                      onPressed: () async {
                        final picked = await showDatePicker(
                          context: context,
                          initialDate: _dueDate,
                          firstDate: DateTime.now(),
                          lastDate: DateTime.now().add(const Duration(days: 90)),
                        );
                        if (picked != null) {
                          setState(() => _dueDate = picked);
                        }
                      },
                      child: const Text('Change Date'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  // Attachment Section with Camera & Gallery / Device options
                  Container(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: Colors.grey.shade300),
                    ),
                    padding: const EdgeInsets.all(10),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            const Row(
                              children: [
                                Icon(Icons.attach_file, size: 15, color: Colors.black54),
                                SizedBox(width: 4),
                                Text(
                                  'Assignment Document / Photo (Optional)',
                                  style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
                                ),
                              ],
                            ),
                            if (_attachedDocumentName != null)
                              InkWell(
                                onTap: () {
                                  setState(() {
                                    _attachedDocumentName = null;
                                    _attachedDocumentKey = null;
                                  });
                                },
                                child: const Text(
                                  'Remove',
                                  style: TextStyle(
                                    fontSize: 10,
                                    color: Colors.red,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        if (_attachedDocumentName == null) ...[
                          OutlinedButton.icon(
                            key: const Key('create_hw_attach_btn'),
                            onPressed: () async {
                              final repo = context.read<HomeworkRepository>();
                              final doc = await DocumentPickerBottomSheet.show(
                                context,
                                title: 'Attach Assignment Document',
                                subtitle:
                                    'Choose from device storage or take a photo with camera (Max 5 MB)',
                                categoryPrefix: 'homework_doc',
                                onUpload: (bytes, fileName) async {
                                  final res = await repo.uploadAttachment(bytes, fileName);
                                  return res['fileKey'] as String? ?? res['attachmentUrl'] as String;
                                },
                              );
                              if (doc != null) {
                                setState(() {
                                  _attachedDocumentName = doc.name;
                                  _attachedDocumentKey = doc.url;
                                });
                              }
                            },
                            icon: const Icon(Icons.upload_file, size: 14),
                            label: const Text('Attach File / Photo (Camera & Gallery)',
                                style: TextStyle(fontSize: 11)),
                            style: OutlinedButton.styleFrom(
                              side: BorderSide(color: Colors.grey.shade300),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            ),
                          ),
                        ] else ...[
                          Row(
                            children: [
                              Icon(
                                _attachedDocumentName!.toLowerCase().endsWith('.pdf')
                                    ? Icons.picture_as_pdf
                                    : Icons.camera_alt_outlined,
                                size: 16,
                                color: _attachedDocumentName!.toLowerCase().endsWith('.pdf')
                                    ? const Color(0xFFB91C1C)
                                    : const Color(0xFF2563EB),
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  _attachedDocumentName!,
                                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w500),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close, size: 16, color: Colors.grey),
                                tooltip: 'Remove Attachment [x]',
                                padding: EdgeInsets.zero,
                                constraints: const BoxConstraints(),
                                onPressed: () {
                                  setState(() {
                                    _attachedDocumentName = null;
                                    _attachedDocumentKey = null;
                                  });
                                },
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  ElevatedButton(
                    key: const Key('submit_homework_btn'),
                    onPressed: () {
                      if (_formKey.currentState!.validate()) {
                        final targetClassId = widget.classId ?? '';
                        final targetSectionId = widget.sectionId ?? '';
                        final subjectId = _selectedSubjectId ??
                            (subjects.isNotEmpty ? subjects.first.id : '');
                        if (targetClassId.isEmpty || targetSectionId.isEmpty || subjectId.isEmpty) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Class, section, and subject must be selected.')),
                          );
                          return;
                        }
                        widget.onSubmitted(
                          CreateHomeworkEvent(
                            classId: targetClassId,
                            sectionId: targetSectionId,
                            subjectId: subjectId,
                            title: _titleController.text.trim(),
                            description: _descController.text.trim(),
                            dueDate: _dueDate.toLocal().toString().split(' ')[0],
                            s3AttachmentKey: _attachedDocumentKey,
                            attachmentName: _attachedDocumentName,
                          ),
                        );
                      }
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.black87,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                    child: const Text('Assign to Class'),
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

void _showSubmissionsReport(BuildContext context, HomeworkModel hw) {
    final repo = context.read<HomeworkRepository>();
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) {
        String filter = 'ALL';
        return FutureBuilder<Map<String, dynamic>>(
          future: repo.fetchHomeworkSubmissions(hw.id),
          builder: (ctx, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const SizedBox(
                height: 260,
                child: Center(child: CircularProgressIndicator()),
              );
            }
            if (snapshot.hasError) {
              return SizedBox(
                height: 220,
                child: Center(child: Text('Failed to load report: ${snapshot.error}')),
              );
            }
            final data = snapshot.data ?? {};
            final summary = (data['summary'] as Map<String, dynamic>?) ?? {};
            final allStudents = (data['students'] as List<dynamic>?) ?? [];
            final total = summary['total_students'] ?? allStudents.length;
            final completed = summary['completed_count'] ?? 0;
            final pending = summary['pending_count'] ?? 0;

            return StatefulBuilder(
              builder: (stCtx, setModalState) {
                final filtered = filter == 'ALL'
                    ? allStudents
                    : allStudents.where((s) => s['status'] == filter).toList();
                return DraggableScrollableSheet(
                  initialChildSize: 0.72,
                  minChildSize: 0.45,
                  maxChildSize: 0.92,
                  expand: false,
                  builder: (_, scrollCtrl) => Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    hw.title,
                                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  Text(
                                    '$completed / $total Completed • $pending Pending',
                                    style: TextStyle(fontSize: 12, color: Colors.grey.shade700),
                                  ),
                                ],
                              ),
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
                        child: Row(
                          children: [
                            for (final entry in [
                              ('ALL', 'All ($total)'),
                              ('COMPLETED', 'Done ($completed)'),
                              ('PENDING', 'Pending ($pending)'),
                            ])
                              Padding(
                                padding: const EdgeInsets.only(right: 8),
                                child: ChoiceChip(
                                  label: Text(entry.$2),
                                  selected: filter == entry.$1,
                                  onSelected: (_) => setModalState(() => filter = entry.$1),
                                ),
                              ),
                          ],
                        ),
                      ),
                      const Divider(),
                      Expanded(
                        child: filtered.isEmpty
                            ? const Center(child: Text('No students in this filter'))
                            : ListView.separated(
                                controller: scrollCtrl,
                                itemCount: filtered.length,
                                separatorBuilder: (_, __) => const Divider(height: 1),
                                itemBuilder: (_, i) {
                                  final st = filtered[i] as Map<String, dynamic>;
                                  final isDone = st['status'] == 'COMPLETED';
                                  final note = (st['submission_text'] as String?)?.trim() ?? '';
                                  final fileName = (st['submission_attachment_name'] as String?)?.trim() ?? '';
                                  return ListTile(
                                    leading: CircleAvatar(
                                      backgroundColor: isDone ? Colors.green.shade50 : Colors.orange.shade50,
                                      child: Icon(
                                        isDone ? Icons.check_circle : Icons.schedule,
                                        color: isDone ? Colors.green.shade700 : Colors.orange.shade700,
                                        size: 20,
                                      ),
                                    ),
                                    title: Text(
                                      st['student_name']?.toString() ?? 'Student',
                                      style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                                    ),
                                    subtitle: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          'Roll: ${st['roll_number'] ?? '-'} • Adm: ${st['admission_number'] ?? '-'}',
                                          style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                                        ),
                                        if (note.isNotEmpty)
                                          Text('Note: $note', style: const TextStyle(fontSize: 12)),
                                        if (fileName.isNotEmpty)
                                          Text('File: $fileName', style: TextStyle(fontSize: 12, color: Colors.blue.shade700)),
                                      ],
                                    ),
                                    trailing: Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                      decoration: BoxDecoration(
                                        color: isDone ? Colors.green.shade50 : Colors.orange.shade50,
                                        borderRadius: BorderRadius.circular(12),
                                      ),
                                      child: Text(
                                        isDone ? 'DONE' : 'PENDING',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: FontWeight.w700,
                                          color: isDone ? Colors.green.shade800 : Colors.orange.shade800,
                                        ),
                                      ),
                                    ),
                                  );
                                },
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
