import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/theme/app_colors.dart';
import '../../academics/models/subject_model.dart';
import '../bloc/materials_bloc.dart';
import '../models/academic_material_model.dart';
import 'academic_materials_view.dart';

class StudyMaterialsFlowView extends StatefulWidget {
  final String classId;
  final String? sectionId;
  final List<SubjectModel> subjects;
  final bool subjectsLoading;
  final String? subjectsError;
  final VoidCallback? onRetrySubjects;
  final ValueChanged<SubjectModel>? onSubjectSelected;
  final bool showBackButton;
  final VoidCallback? onBack;

  const StudyMaterialsFlowView({
    super.key,
    required this.classId,
    this.sectionId,
    required this.subjects,
    this.subjectsLoading = false,
    this.subjectsError,
    this.onRetrySubjects,
    this.onSubjectSelected,
    this.showBackButton = false,
    this.onBack,
  });

  @override
  StudyMaterialsFlowViewState createState() => StudyMaterialsFlowViewState();
}

class StudyMaterialsFlowViewState extends State<StudyMaterialsFlowView> {
  final List<_StudyMaterialsStage> _history = [];
  _StudyMaterialsStage _stage = _StudyMaterialsStage.subjects;
  SubjectModel? _selectedSubject;
  StudyMaterialsTopic? _selectedTopic;
  List<AcademicMaterialModel> _materials = [];
  bool _isLoadingMaterials = false;
  String? _materialsError;

  bool get canNavigateBack => _history.isNotEmpty;

  void handleSystemBack() {
    if (canNavigateBack) _navigateBack();
  }

  void _navigateBack() {
    if (_history.isEmpty) {
      widget.onBack?.call();
      return;
    }

    setState(() {
      _stage = _history.removeLast();
      if (_stage != _StudyMaterialsStage.documents) {
        _selectedTopic = null;
      }
    });
  }

  void _selectSubject(SubjectModel subject) {
    setState(() {
      _history.add(_StudyMaterialsStage.subjects);
      _stage = _StudyMaterialsStage.topics;
      _selectedSubject = subject;
      _selectedTopic = null;
      _materials = [];
      _isLoadingMaterials = widget.classId.isNotEmpty;
      _materialsError = widget.classId.isEmpty
          ? 'Your class information is not available. Please contact your school.'
          : null;
    });
    widget.onSubjectSelected?.call(subject);

    if (widget.classId.isEmpty) return;
    _loadMaterials(subject);
  }

  void _loadMaterials(SubjectModel subject) {
    try {
      context.read<MaterialsBloc>().add(
        LoadClassMaterialsEvent(
          widget.classId,
          subject.id,
          sectionId: widget.sectionId,
        ),
      );
    } catch (error) {
      setState(() {
        _isLoadingMaterials = false;
        _materialsError = 'Unable to load study materials: $error';
      });
    }
  }

  void _retryMaterials() {
    final subject = _selectedSubject;
    if (subject == null) return;
    setState(() {
      _isLoadingMaterials = true;
      _materialsError = null;
      _materials = [];
    });
    _loadMaterials(subject);
  }

  List<StudyMaterialsTopic> _buildTopics(
    SubjectModel subject,
    List<AcademicMaterialModel> materials,
  ) {
    final topicNames = _topicsForSubject(subject.name);
    final grouped = <String, List<AcademicMaterialModel>>{
      for (final name in topicNames) name: <AcademicMaterialModel>[],
    };
    final dynamicGroups = <String, List<AcademicMaterialModel>>{};
    final otherMaterials = <AcademicMaterialModel>[];

    for (final material in materials) {
      final materialType = material.materialType?.trim() ?? '';
      final searchableText = _normalise([
        material.title,
        material.description ?? '',
        material.fileName,
        materialType,
      ].join(' '));
      String? matchedTopic;
      for (final topic in topicNames) {
        final normalisedTopic = _normalise(topic);
        if (_normalise(materialType) == normalisedTopic ||
            searchableText.contains(normalisedTopic)) {
          matchedTopic = topic;
          break;
        }
      }

      if (matchedTopic != null) {
        grouped[matchedTopic]!.add(material);
      } else if (materialType.isNotEmpty &&
          _normalise(materialType) != 'study material') {
        dynamicGroups
            .putIfAbsent(materialType, () => <AcademicMaterialModel>[])
            .add(material);
      } else {
        otherMaterials.add(material);
      }
    }

    final topics = topicNames
        .map(
          (name) => StudyMaterialsTopic(
            name: name,
            materials: grouped[name]!,
          ),
        )
        .toList();
    topics.addAll(
      dynamicGroups.entries.map(
        (entry) => StudyMaterialsTopic(
          name: entry.key,
          materials: entry.value,
        ),
      ),
    );
    if (otherMaterials.isNotEmpty) {
      topics.add(
        StudyMaterialsTopic(
          name: 'Other Materials',
          materials: otherMaterials,
        ),
      );
    }
    return topics;
  }

  @override
  Widget build(BuildContext context) {
    return PopScope<Object?>(
      canPop: !canNavigateBack,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && canNavigateBack) _navigateBack();
      },
      child: Scaffold(
        backgroundColor: AppColors.scaffoldBackground,
        body: BlocConsumer<MaterialsBloc, MaterialsState>(
          listener: (context, state) {
            if (state is MaterialsLoaded &&
                state.subjectId == _selectedSubject?.id &&
                state.classId == widget.classId) {
              setState(() {
                _materials = state.materials;
                _isLoadingMaterials = false;
                _materialsError = null;
              });
            } else if (state is MaterialsError) {
              if (state.subjectId == _selectedSubject?.id &&
                  state.classId == widget.classId) {
                setState(() {
                  _isLoadingMaterials = false;
                  _materialsError = state.message;
                });
              } else if (state.subjectId == null) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(state.message),
                    backgroundColor: AppColors.error,
                  ),
                );
              }
            } else if (state is MaterialOperationSuccess) {
              if (state.downloadUrl != null &&
                  state.downloadUrl!.isNotEmpty) {
                AcademicMaterialsView.showAttachmentViewer(
                  context,
                  state.downloadUrl!,
                  state.fileName,
                );
              } else {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(state.message),
                    backgroundColor: AppColors.primaryText,
                  ),
                );
              }
            }
          },
          builder: (context, state) {
            if (_stage == _StudyMaterialsStage.subjects) {
              return SubjectSelectionScreen(
                subjects: widget.subjects,
                isLoading: widget.subjectsLoading,
                errorMessage: widget.subjectsError,
                showBackButton: widget.showBackButton,
                onBack: widget.onBack,
                onRetry: widget.onRetrySubjects,
                selectedSubjectId: _selectedSubject?.id,
                onSubjectSelected: _selectSubject,
              );
            }

            final subject = _selectedSubject;
            if (subject == null) {
              return const Center(
                child: Text('Select a subject to view study materials.'),
              );
            }

            if (state is MaterialUploading) {
              return const Center(
                child: CircularProgressIndicator(
                  color: AppColors.primaryAccent,
                  strokeWidth: 2,
                ),
              );
            }

            if (_materialsError != null) {
              return _MaterialsErrorView(
                subjectName: subject.name,
                message: _materialsError!,
                onBack: _navigateBack,
                onRetry: _retryMaterials,
              );
            }

            if (_isLoadingMaterials) {
              return _MaterialsLoadingView(
                title: subject.name,
                onBack: _navigateBack,
              );
            }

            final topics = _buildTopics(subject, _materials);
            if (_stage == _StudyMaterialsStage.topics) {
              return SubjectDetailScreen(
                subject: subject,
                topics: topics,
                onBack: _navigateBack,
                onTopicSelected: (topic) {
                  setState(() {
                    _history.add(_StudyMaterialsStage.topics);
                    _stage = _StudyMaterialsStage.documents;
                    _selectedTopic = topic;
                  });
                },
              );
            }

            final selectedTopic = _selectedTopic;
            if (selectedTopic == null) {
              return const Center(child: Text('Select a topic to continue.'));
            }
            final topic = topics.firstWhere(
              (item) => item.name == selectedTopic.name,
              orElse: () => selectedTopic,
            );
            return TopicDocumentsScreen(
              subjectName: subject.name,
              topic: topic,
              onBack: _navigateBack,
              onOpenDocument: (material) {
                context.read<MaterialsBloc>().add(
                  DownloadMaterialEvent(material.id),
                );
              },
            );
          },
        ),
      ),
    );
  }
}

class SubjectSelectionScreen extends StatelessWidget {
  final List<SubjectModel> subjects;
  final bool isLoading;
  final String? errorMessage;
  final String? selectedSubjectId;
  final bool showBackButton;
  final VoidCallback? onBack;
  final VoidCallback? onRetry;
  final ValueChanged<SubjectModel> onSubjectSelected;

  const SubjectSelectionScreen({
    super.key,
    required this.subjects,
    required this.isLoading,
    required this.errorMessage,
    required this.selectedSubjectId,
    required this.showBackButton,
    required this.onBack,
    required this.onRetry,
    required this.onSubjectSelected,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _StudyMaterialsHeader(
            eyebrow: 'Study Materials',
            title: 'Select Subject',
            subtitle: 'Choose a subject to view study materials.',
            showBackButton: showBackButton,
            onBack: onBack,
          ),
          const SizedBox(height: 20),
          if (isLoading)
            const _CenteredProgress()
          else if (errorMessage != null)
            _InlineMessage(
              icon: Icons.cloud_off_outlined,
              message: errorMessage!,
              actionLabel: onRetry == null ? null : 'Try again',
              onAction: onRetry,
            )
          else if (subjects.isEmpty)
            const _InlineMessage(
              icon: Icons.menu_book_outlined,
              message: 'No subjects are available for your class yet.',
            )
          else
            LayoutBuilder(
              builder: (context, constraints) {
                final columns = constraints.maxWidth >= 720 ? 3 : 2;
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: subjects.length,
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: columns,
                    crossAxisSpacing: 12,
                    mainAxisSpacing: 12,
                    mainAxisExtent: 112,
                  ),
                  itemBuilder: (context, index) {
                    final subject = subjects[index];
                    return SubjectCard(
                      subject: subject,
                      isSelected: subject.id == selectedSubjectId,
                      onTap: () => onSubjectSelected(subject),
                    );
                  },
                );
              },
            ),
        ],
      ),
    );
  }
}

class SubjectDetailScreen extends StatelessWidget {
  final SubjectModel subject;
  final List<StudyMaterialsTopic> topics;
  final VoidCallback onBack;
  final ValueChanged<StudyMaterialsTopic> onTopicSelected;

  const SubjectDetailScreen({
    super.key,
    required this.subject,
    required this.topics,
    required this.onBack,
    required this.onTopicSelected,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _StudyMaterialsHeader(
            eyebrow: 'Study Materials',
            title: subject.name,
            subtitle: 'Learning resources for ${subject.name}.',
            showBackButton: true,
            onBack: onBack,
          ),
          const SizedBox(height: 22),
          const _SectionHeading(title: 'Topics'),
          const SizedBox(height: 10),
          if (topics.isEmpty)
            const _InlineMessage(
              icon: Icons.folder_open_outlined,
              message: 'No topic folders are available for this subject yet.',
            )
          else
            ...topics.map(
              (topic) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: TopicFolderCard(
                  topicName: topic.name,
                  fileCount: topic.materials.length,
                  onTap: () => onTopicSelected(topic),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class TopicDocumentsScreen extends StatelessWidget {
  final String subjectName;
  final StudyMaterialsTopic topic;
  final VoidCallback onBack;
  final ValueChanged<AcademicMaterialModel> onOpenDocument;

  const TopicDocumentsScreen({
    super.key,
    required this.subjectName,
    required this.topic,
    required this.onBack,
    required this.onOpenDocument,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _StudyMaterialsHeader(
            eyebrow: '$subjectName  /  ${topic.name}',
            title: 'Files',
            subtitle: '${topic.materials.length} available files.',
            showBackButton: true,
            onBack: onBack,
          ),
          const SizedBox(height: 18),
          if (topic.materials.isEmpty)
            const _InlineMessage(
              icon: Icons.folder_open_outlined,
              message: 'No documents are available in this topic yet.',
            )
          else
            ...topic.materials.map(
              (material) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: StudyMaterialFileCard(
                  material: material,
                  onOpen: () => onOpenDocument(material),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class SubjectCard extends StatelessWidget {
  final SubjectModel subject;
  final bool isSelected;
  final VoidCallback onTap;

  const SubjectCard({
    super.key,
    required this.subject,
    required this.isSelected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final icon = _subjectIcon(subject.name);
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        splashColor: AppColors.primaryAccentLight,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: isSelected ? AppColors.primaryAccent : AppColors.border,
              width: isSelected ? 1.5 : 1,
            ),
            boxShadow: const [
              BoxShadow(
                color: Color(0x080F172A),
                blurRadius: 8,
                offset: Offset(0, 2),
              ),
            ],
          ),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: AppColors.indigo50,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.indigo100),
                ),
                child: Icon(icon, color: AppColors.primaryAccent, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  subject.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.primaryText,
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              const Icon(
                Icons.chevron_right_rounded,
                color: AppColors.secondaryText,
                size: 20,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class TopicFolderCard extends StatelessWidget {
  final String topicName;
  final int fileCount;
  final VoidCallback onTap;

  const TopicFolderCard({
    super.key,
    required this.topicName,
    required this.fileCount,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: AppColors.border),
          ),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  color: AppColors.indigo50,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.folder_outlined,
                  color: AppColors.primaryAccent,
                  size: 21,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      topicName,
                      style: const TextStyle(
                        color: AppColors.primaryText,
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '$fileCount ${fileCount == 1 ? 'file' : 'files'}',
                      style: const TextStyle(
                        color: AppColors.secondaryText,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
              const Icon(
                Icons.chevron_right_rounded,
                color: AppColors.secondaryText,
                size: 21,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class StudyMaterialFileCard extends StatelessWidget {
  final AcademicMaterialModel material;
  final VoidCallback onOpen;

  const StudyMaterialFileCard({
    super.key,
    required this.material,
    required this.onOpen,
  });

  @override
  Widget build(BuildContext context) {
    final fileType = _fileType(material);
    final fileColor = _fileTypeColor(fileType);
    final uploadDate = _formatUploadDate(material.createdAt);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x080F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: fileColor.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(11),
                  border: Border.all(color: fileColor.withValues(alpha: 0.16)),
                ),
                child: Icon(_fileTypeIcon(fileType), color: fileColor, size: 22),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      material.title.trim().isNotEmpty
                          ? material.title
                          : material.fileName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.primaryText,
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${material.fileName}  ·  $fileType',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.secondaryText,
                        fontSize: 11,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text(
                material.formattedSize,
                style: const TextStyle(
                  color: AppColors.secondaryText,
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 12,
            runSpacing: 6,
            children: [
              _FileMetadata(
                icon: Icons.calendar_today_outlined,
                label: uploadDate,
              ),
              _FileMetadata(
                icon: Icons.person_outline_rounded,
                label: material.teacherName?.trim().isNotEmpty == true
                    ? material.teacherName!.trim()
                    : 'Teacher',
              ),
            ],
          ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerRight,
            child: OutlinedButton.icon(
              onPressed: onOpen,
              icon: const Icon(Icons.open_in_new_rounded, size: 16),
              label: const Text('Open'),
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.primaryAccent,
                side: const BorderSide(color: AppColors.indigo200),
                backgroundColor: AppColors.indigo50,
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 8,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(10),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class StudyMaterialsTopic {
  final String name;
  final List<AcademicMaterialModel> materials;

  const StudyMaterialsTopic({
    required this.name,
    required this.materials,
  });
}

enum _StudyMaterialsStage { subjects, topics, documents }

class _StudyMaterialsHeader extends StatelessWidget {
  final String eyebrow;
  final String title;
  final String subtitle;
  final bool showBackButton;
  final VoidCallback? onBack;

  const _StudyMaterialsHeader({
    required this.eyebrow,
    required this.title,
    required this.subtitle,
    required this.showBackButton,
    required this.onBack,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (showBackButton) ...[
          IconButton(
            tooltip: 'Back',
            onPressed: onBack,
            icon: const Icon(
              Icons.arrow_back_rounded,
              color: AppColors.primaryAccent,
            ),
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints.tightFor(width: 40, height: 40),
          ),
          const SizedBox(width: 8),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                eyebrow,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  color: AppColors.primaryAccent,
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 7),
              Text(
                title,
                style: const TextStyle(
                  color: AppColors.primaryText,
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: const TextStyle(
                  color: AppColors.secondaryText,
                  fontSize: 12,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SectionHeading extends StatelessWidget {
  final String title;

  const _SectionHeading({required this.title});

  @override
  Widget build(BuildContext context) {
    return Text(
      title,
      style: const TextStyle(
        color: AppColors.primaryText,
        fontSize: 15,
        fontWeight: FontWeight.w700,
      ),
    );
  }
}

class _FileMetadata extends StatelessWidget {
  final IconData icon;
  final String label;

  const _FileMetadata({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 13, color: AppColors.secondaryText),
        const SizedBox(width: 5),
        Text(
          label,
          style: const TextStyle(
            color: AppColors.secondaryText,
            fontSize: 11,
          ),
        ),
      ],
    );
  }
}

class _MaterialsLoadingView extends StatelessWidget {
  final String title;
  final VoidCallback onBack;

  const _MaterialsLoadingView({required this.title, required this.onBack});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 20),
          child: _StudyMaterialsHeader(
            eyebrow: 'Study Materials',
            title: title,
            subtitle: 'Loading topics and files.',
            showBackButton: true,
            onBack: onBack,
          ),
        ),
        const Expanded(child: _CenteredProgress()),
      ],
    );
  }
}

class _MaterialsErrorView extends StatelessWidget {
  final String subjectName;
  final String message;
  final VoidCallback onBack;
  final VoidCallback onRetry;

  const _MaterialsErrorView({
    required this.subjectName,
    required this.message,
    required this.onBack,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _StudyMaterialsHeader(
            eyebrow: 'Study Materials',
            title: subjectName,
            subtitle: 'Could not load this subject’s materials.',
            showBackButton: true,
            onBack: onBack,
          ),
          const SizedBox(height: 20),
          _InlineMessage(
            icon: Icons.cloud_off_outlined,
            message: message,
            actionLabel: 'Try again',
            onAction: onRetry,
          ),
        ],
      ),
    );
  }
}

class _CenteredProgress extends StatelessWidget {
  const _CenteredProgress();

  @override
  Widget build(BuildContext context) {
    return const SizedBox(
      height: 180,
      child: Center(
        child: CircularProgressIndicator(
          color: AppColors.primaryAccent,
          strokeWidth: 2,
        ),
      ),
    );
  }
}

class _InlineMessage extends StatelessWidget {
  final IconData icon;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;

  const _InlineMessage({
    required this.icon,
    required this.message,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Icon(icon, color: AppColors.primaryAccent, size: 28),
          const SizedBox(height: 8),
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(
              color: AppColors.secondaryText,
              fontSize: 13,
            ),
          ),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: 8),
            TextButton(onPressed: onAction, child: Text(actionLabel!)),
          ],
        ],
      ),
    );
  }
}

List<String> _topicsForSubject(String subjectName) {
  final subject = _normalise(subjectName);
  if (subject.contains('social science')) {
    return const ['History', 'Geography', 'Civics', 'Economics', 'Map Work'];
  }
  if (subject.contains('english')) {
    return const [
      'Grammar',
      'Literature',
      'Writing Skills',
      'Reading Comprehension',
      'Vocabulary',
    ];
  }
  if (subject.contains('mathematics') || subject == 'math' || subject == 'maths') {
    return const [
      'Algebra',
      'Geometry',
      'Trigonometry',
      'Statistics',
      'Mensuration',
    ];
  }
  if (subject.contains('science')) {
    return const ['Physics', 'Chemistry', 'Biology', 'Practical', 'Notes'];
  }
  if (subject.contains('hindi')) {
    return const [
      'Grammar',
      'Literature',
      'Writing Skills',
      'Reading Comprehension',
      'Vocabulary',
    ];
  }
  if (subject.contains('computer') || subject.contains('informatics')) {
    return const [
      'Fundamentals',
      'Programming',
      'Applications',
      'Practical',
      'Notes',
    ];
  }
  return const [];
}

String _normalise(String value) => value
    .toLowerCase()
    .replaceAll(RegExp(r'[^a-z0-9]+'), ' ')
    .trim();

IconData _subjectIcon(String subjectName) {
  final subject = _normalise(subjectName);
  if (subject.contains('social science')) return Icons.public_outlined;
  if (subject.contains('mathematics') ||
      subject == 'math' ||
      subject == 'maths') {
    return Icons.calculate_outlined;
  }
  if (subject.contains('science')) return Icons.science_outlined;
  if (subject.contains('english')) return Icons.menu_book_outlined;
  if (subject.contains('hindi')) return Icons.translate_rounded;
  if (subject.contains('computer') || subject.contains('informatics')) {
    return Icons.computer_outlined;
  }
  return Icons.auto_stories_outlined;
}

String _fileType(AcademicMaterialModel material) {
  final fileName = material.fileName.toLowerCase();
  final contentType = material.contentType.toLowerCase();
  if (fileName.endsWith('.pdf') || contentType.contains('pdf')) return 'PDF';
  if (fileName.endsWith('.doc') ||
      fileName.endsWith('.docx') ||
      contentType.contains('word')) {
    return 'DOCX';
  }
  if (fileName.endsWith('.ppt') ||
      fileName.endsWith('.pptx') ||
      contentType.contains('presentation')) {
    return 'PPT';
  }
  return 'FILE';
}

IconData _fileTypeIcon(String fileType) {
  switch (fileType) {
    case 'PDF':
      return Icons.picture_as_pdf_outlined;
    case 'DOCX':
      return Icons.description_outlined;
    case 'PPT':
      return Icons.slideshow_outlined;
    default:
      return Icons.insert_drive_file_outlined;
  }
}

Color _fileTypeColor(String fileType) {
  switch (fileType) {
    case 'PDF':
      return const Color(0xFFDC4C4C);
    case 'DOCX':
      return const Color(0xFF3B82F6);
    case 'PPT':
      return const Color(0xFFEA8A35);
    default:
      return AppColors.primaryAccent;
  }
}

String _formatUploadDate(String value) {
  final date = DateTime.tryParse(value);
  if (date == null) return 'Date unavailable';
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
