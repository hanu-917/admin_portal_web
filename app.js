// Global helper: toggle password field visibility (used by settings password inputs)
function togglePassVis(inputId, iconEl) {
    const input = document.getElementById(inputId);
    if (!input) return;
    if (input.type === 'password') {
        input.type = 'text';
        iconEl.textContent = 'visibility';
    } else {
        input.type = 'password';
        iconEl.textContent = 'visibility_off';
    }
}

// Global helper: toggle collapsible password panel open/close
function togglePwdPanel(key) {
    const panel = document.getElementById('pwd-panel-' + key);
    const chevron = document.getElementById('pwd-chevron-' + key);
    if (!panel) return;
    const isOpen = panel.style.display !== 'none';
    panel.style.display = isOpen ? 'none' : 'block';
    if (chevron) chevron.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(90deg)';
    // Clear fields when closing
    if (isOpen) {
        panel.querySelectorAll('input[type="password"], input[type="text"]').forEach(function (el) { el.value = ''; el.type = 'password'; });
        panel.querySelectorAll('.material-symbols-outlined[onclick*="togglePassVis"]').forEach(function (el) { el.textContent = 'visibility_off'; });
        const matchMsgs = panel.querySelectorAll('[id$="-pass-match-msg"]');
        matchMsgs.forEach(function (el) { el.style.display = 'none'; });
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // 0. Authentication Logic
    const API_BASE_URL = 'http://localhost:5000/api';
    const loginOverlay = document.getElementById('login-overlay');
    const loginForm = document.getElementById('admin-login-form');
    const loginError = document.getElementById('login-error');

    // Global-ish state for shared data
    let allDepartments = [];
    let allFaculties = [];
    let allInstitutions = [];
    let systemConfig = {}; // Store system-wide configuration
    let usersData = [];
    let allLogsData = [];

    let selectedScheduleFaculties = ["All Faculties"];
    let selectedScheduleDepartments = ["All Departments"];

    let selectedCreateScheduleFaculties = ["All Faculties"];
    let selectedCreateScheduleDepartments = ["All Departments"];

    function checkAuth() {
        const token = localStorage.getItem('token');
        if (!token) {
            loginOverlay.classList.add('show');
            return false;
        }
        loginOverlay.classList.remove('show');
        return true;
    }

    // Helper for authorized fetches
    async function authFetch(url, options = {}) {
        const token = localStorage.getItem('token');
        const headers = {
            ...options.headers,
            'Authorization': `Bearer ${token}`
        };

        // If body is NOT FormData, default to application/json
        if (!(options.body instanceof FormData)) {
            headers['Content-Type'] = 'application/json';
        }

        const response = await fetch(url, { ...options, headers });
        if (response.status === 401) {
            localStorage.removeItem('token');
            checkAuth();
            throw new Error('Unauthorized');
        }
        return response;
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const email = document.getElementById('login-email').value;
            const password = document.getElementById('login-password').value;

            try {
                const response = await fetch(`${API_BASE_URL}/auth/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, password })
                });

                const result = await response.json();
                if (result.success) {
                    if (result.user.role !== 'admin') {
                        loginError.textContent = 'Access restricted to administrators only.';
                        loginError.style.display = 'block';
                        return;
                    }
                    localStorage.setItem('token', result.accessToken);
                    localStorage.setItem('adminUser', JSON.stringify(result.user));
                    loginOverlay.classList.remove('show');
                    // Refresh data
                    initDashboard();
                } else {
                    loginError.textContent = result.message || 'Invalid email or password';
                    loginError.style.display = 'block';
                }
            } catch (error) {
                loginError.textContent = 'Server connection error';
                loginError.style.display = 'block';
            }
        });
    }

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            localStorage.removeItem('token');
            localStorage.removeItem('adminUser');
            window.location.reload();
        });
    }

    // Initial check
    if (!checkAuth()) {
        // Stop execution of other things if not logged in? 
        // Or just let them fail and show overlay
    }

    function initDashboard() {
        fetchUsers();
        fetchDepartments();
        fetchFaculties();
        fetchInstitutions();
        fetchSchedules();
        fetchCalendars();
        updateDashboardStats();
        fetchLogs();
        fetchSystemMessages();
    }

    // (Moved init call to the bottom of the script)

    // 1. Navigation Logic
    const navItems = document.querySelectorAll('.nav-item');
    const viewSections = document.querySelectorAll('.view-section');
    const headerTitle = document.getElementById('section-title');

    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            if (item.id === 'logout-btn') return;

            // Handle dropdown toggle
            if (item.classList.contains('dropdown-toggle')) {
                const group = item.closest('.nav-group');
                if (group) {
                    group.classList.toggle('expanded');
                }
                return;
            }

            navItems.forEach(n => n.classList.remove('active'));
            item.classList.add('active');

            const target = item.getAttribute('data-target');
            if (target) {
                viewSections.forEach(v => v.classList.remove('active'));
                const targetSection = document.getElementById(target);
                if (targetSection) {
                    targetSection.classList.add('active');
                }

                // Update Header Title

                // Update Header Title
                const span = item.querySelector('span:not(.material-symbols-outlined)');
                if (span) {
                    headerTitle.textContent = span.textContent;
                }

                const createUserBtn = document.getElementById('open-create-user-modal');
                if (createUserBtn) {
                    createUserBtn.style.display = target === 'users' ? 'flex' : 'none';
                }

                if (target === 'reports') {
                    initReportsPage();
                }

                if (target === 'settings') {
                    fetchSystemSettings();
                }

                if (target === 'system-messages') {
                    fetchSystemMessages();
                }
            }
        });
    });

    // Schedule Modal Logic
    const scheduleModal = document.getElementById('upload-schedule-modal');
    const openScheduleModalBtn = document.getElementById('open-upload-schedule-modal');
    const closeScheduleModalBtns = document.querySelectorAll('.close-schedule-modal, .close-schedule-modal-btn');

    const quickUploadBtn = document.getElementById('quick-action-upload-schedule');
    const quickCreateBtn = document.getElementById('quick-action-create-schedule');
    const quickReportBtn = document.getElementById('quick-action-generate-report');
    const sectionUploadBtn = document.getElementById('section-action-upload-schedule');

    const openScheduleModalHandler = async () => {
        if (scheduleModal) scheduleModal.classList.add('show');
        await populateScheduleDropdowns();
    };

    if (openScheduleModalBtn) openScheduleModalBtn.addEventListener('click', openScheduleModalHandler);
    if (quickUploadBtn) quickUploadBtn.addEventListener('click', openScheduleModalHandler);
    if (quickCreateBtn) quickCreateBtn.addEventListener('click', () => {
        if (typeof openCreateScheduleModalHandler === 'function') openCreateScheduleModalHandler();
    });
    if (quickReportBtn) quickReportBtn.addEventListener('click', () => {
        const reportNavItem = document.querySelector('.nav-item[data-target="reports"]');
        if (reportNavItem) reportNavItem.click();
    });
    if (sectionUploadBtn) sectionUploadBtn.addEventListener('click', openScheduleModalHandler);

    closeScheduleModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (scheduleModal) scheduleModal.classList.remove('show');
        });
    });

    window.addEventListener('click', (e) => {
        if (scheduleModal && e.target === scheduleModal) {
            scheduleModal.classList.remove('show');
        }
    });

    // Digital Schedule Editor Logic
    const digitalEditorPage = document.getElementById('digital-schedule-editor-page');
    const editorTitle = document.getElementById('editor-schedule-title');
    const digitalScheduleBody = document.getElementById('digital-schedule-body');
    const closeEditorBtns = document.querySelectorAll('.close-editor-modal, .close-editor-modal-btn');

    let currentEditingSchedule = null;

    const openDigitalScheduleEditor = (scheduleId) => {
        // Find the schedule in the global allSchedules array
        const s = allSchedules.find(item => item.id === scheduleId);
        currentEditingSchedule = s;
        if (s && editorTitle) {
            editorTitle.textContent = `Schedule: ${s.title || 'Digital Template'}`;
        }

        if (digitalEditorPage) {
            viewSections.forEach(v => v.classList.remove('active'));
            digitalEditorPage.classList.add('active');
        }
        generateDigitalScheduleTable();
    };
    window.openDigitalScheduleEditor = openDigitalScheduleEditor;

    function parseCourseData(rawVal) {
        if (!rawVal) return { title: '', type: 'Lec' };
        if (rawVal.includes(' | ')) {
            const parts = rawVal.split(' | ');
            return { title: parts[0], type: parts[1] };
        }
        return { title: rawVal, type: 'Lec' };
    }

    function generateDigitalScheduleTable() {
        if (!digitalScheduleBody) return;

        const timeSlots = [
            "2:00 - 3:45",
            "3:50 - 6:20",
            "7:35 - 9:20",
            "9:25 - 12:05"
        ];
        const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

        let html = '';
        const savedContent = currentEditingSchedule ? (currentEditingSchedule.content || {}) : {};

        days.forEach((dayName, dayIndex) => {
            let rowHtml = `<tr>\n                    <td style="font-weight: 600; background: #f8fafc;">${dayName}</td>`;
            timeSlots.forEach((time, slotIndex) => {
                const rawVal = savedContent[`${slotIndex}-${dayIndex}`];
                let cellHtml = '';
                if (rawVal) {
                    const parsed = parseCourseData(rawVal);
                    cellHtml = `
                        <div class="course-name" style="font-size: 0.8rem; font-weight: 600; color: var(--primary); line-height: 1.2; margin-bottom: 4px;">${parsed.title}</div>
                        <span class="course-type-tag badge" onclick="event.stopPropagation(); window.toggleCourseType(this);" style="cursor: pointer; display: inline-block; background: ${parsed.type === 'Lec' ? '#e0e7ff' : '#dcfce7'}; color: ${parsed.type === 'Lec' ? '#3730a3' : '#166534'}; padding: 2px 6px; font-size: 0.7rem; border-radius: 4px;">${parsed.type}</span>
                    `;
                }
                rowHtml += `\n                    <td onclick="openCoursePicker(this)" style="cursor: pointer; position: relative; min-height: 50px; height: 50px; padding: 10px; vertical-align: top;" class="schedule-slot" data-slot="${slotIndex}-${dayIndex}">${cellHtml}</td>`;
            });
            rowHtml += `\n                </tr>`;
            html += rowHtml;
        });
        digitalScheduleBody.innerHTML = html;
    }

    window.toggleCourseType = function (tagEl) {
        const currentType = tagEl.innerText.trim();
        if (currentType === 'Lec') {
            tagEl.innerText = 'Lab';
            tagEl.style.background = '#dcfce7';
            tagEl.style.color = '#166534';
        } else {
            tagEl.innerText = 'Lec';
            tagEl.style.background = '#e0e7ff';
            tagEl.style.color = '#3730a3';
        }
    };

    async function saveDigitalScheduleContent() {
        if (!currentEditingSchedule) return;

        const btn = document.getElementById('save-digital-schedule-btn');
        const originalHtml = btn.innerHTML;
        btn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 1.1rem; animation: spin 2s linear infinite;">sync</span> Saving...';
        btn.disabled = true;

        try {
            const slots = document.querySelectorAll('.schedule-slot');
            const content = {};
            slots.forEach(slot => {
                const slotKey = slot.dataset.slot;
                const courseNameEl = slot.querySelector('.course-name');
                const courseTypeEl = slot.querySelector('.course-type-tag');
                if (courseNameEl) {
                    const courseName = courseNameEl.innerText.trim();
                    const courseType = courseTypeEl ? courseTypeEl.innerText.trim() : 'Lec';
                    content[slotKey] = `${courseName} | ${courseType}`;
                } else if (slot.innerText.trim()) {
                    content[slotKey] = slot.innerText.trim();
                }
            });

            const response = await authFetch(`${API_BASE_URL}/schedules/${currentEditingSchedule.id}/content`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content })
            });

            const result = await response.json();
            if (result.success) {
                alert('Schedule saved successfully');
                // Update local data
                currentEditingSchedule.content = content;
                fetchSchedules(); // Refresh lists
            } else {
                alert('Error saving schedule: ' + result.message);
            }
        } catch (error) {
            console.error('Error saving digital schedule:', error);
            alert('Failed to save schedule');
        } finally {
            btn.innerHTML = originalHtml;
            btn.disabled = false;
        }
    }

    const saveBtn = document.getElementById('save-digital-schedule-btn');
    if (saveBtn) {
        saveBtn.onclick = saveDigitalScheduleContent;
    }

    async function openCoursePicker(cell) {
        if (!currentEditingSchedule) return;

        // Create or get course picker element
        let picker = document.getElementById('course-slot-picker');
        if (!picker) {
            picker = document.createElement('div');
            picker.id = 'course-slot-picker';
            picker.style.cssText = `
                position: fixed;
                background: white;
                border: 1px solid var(--border);
                border-radius: 12px;
                box-shadow: 0 10px 25px rgba(0,0,0,0.1);
                z-index: 10000;
                width: 250px;
                padding: 10px;
                display: none;
            `;
            document.body.appendChild(picker);
        }

        // Fetch courses for this specific context
        const deptId = currentEditingSchedule.departments && currentEditingSchedule.departments.length > 0 ? currentEditingSchedule.departments[0] : '';
        // Note: Departments in currentEditingSchedule might be names if we didn't store IDs. 
        // Let's resolve the ID if needed.
        let actualDeptId = deptId;
        const foundDept = allDepartments.find(d => d.name === deptId || d.id === deptId);
        if (foundDept) actualDeptId = foundDept.id;

        const year = currentEditingSchedule.academic_years && currentEditingSchedule.academic_years.length > 0 ? currentEditingSchedule.academic_years[0] : '';
        const semester = currentEditingSchedule.semester || '';

        picker.innerHTML = '<div style="padding: 10px; text-align: center; color: var(--text-muted);">Loading courses...</div>';

        // Positioning
        const rect = cell.getBoundingClientRect();
        picker.style.top = `${rect.bottom + window.scrollY + 5}px`;
        picker.style.left = `${rect.left + window.scrollX}px`;
        picker.style.display = 'block';

        try {
            const queryParams = new URLSearchParams({
                department_id: actualDeptId,
                year: year,
                semester: semester
            });
            const response = await authFetch(`${API_BASE_URL}/courses?${queryParams}`);
            const result = await response.json();

            if (result.success && result.data.length > 0) {
                let pickerHtml = `
                    <div style="margin-bottom: 8px; font-weight: 600; font-size: 0.8rem; color: var(--text-muted); padding: 0 5px;">Select Course</div>
                    <div class="picker-list" style="max-height: 200px; overflow-y: auto;">
                `;
                result.data.forEach(course => {
                    const escapedTitle = course.title.replace(/'/g, "\\'");
                    pickerHtml += `
                            <div class="picker-item" style="padding: 8px 12px; cursor: pointer; border-radius: 8px; font-size: 0.9rem; margin-bottom: 2px;" 
                                 onmouseover="this.style.background='#f1f5f9'" onmouseout="this.style.background='white'"
                                 onclick="selectCourseForCell('${escapedTitle}', this.parentElement.parentElement.targetCell)">
                                <div style="font-weight: 600;">${course.title}</div>
                                <div style="font-size: 0.75rem; color: var(--text-muted);">${course.course_code}</div>
                            </div>
                        `;
                });
                pickerHtml += '</div>';
                picker.innerHTML = pickerHtml;
            } else {
                picker.innerHTML = `
                    <div style="padding: 10px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">
                        No courses found for ${currentEditingSchedule.title || 'this section'}
                        <div style="margin-top: 10px;">
                            <button class="btn btn-secondary btn-sm" style="width: 100%;" onclick="this.parentElement.parentElement.style.display='none'">Close</button>
                        </div>
                    </div>`;
            }
            picker.targetCell = cell;
        } catch (error) {
            console.error('Error fetching courses for picker:', error);
            picker.innerHTML = '<div style="padding: 10px; text-align: center; color: #ef4444;">Error loading courses</div>';
        }

        // Close on click outside
        const closePicker = (e) => {
            if (!picker.contains(e.target) && e.target !== cell) {
                picker.style.display = 'none';
                document.removeEventListener('click', closePicker);
            }
        };
        setTimeout(() => document.addEventListener('click', closePicker), 10);
    }

    function selectCourseForCell(courseTitle, cell) {
        if (!cell) return;
        if (courseTitle) {
            cell.innerHTML = `
                <div class="course-name" style="font-size: 0.8rem; font-weight: 600; color: var(--primary); line-height: 1.2; margin-bottom: 4px;">${courseTitle}</div>
                <span class="course-type-tag badge" onclick="event.stopPropagation(); window.toggleCourseType(this);" style="cursor: pointer; display: inline-block; background: #e0e7ff; color: #3730a3; padding: 2px 6px; font-size: 0.7rem; border-radius: 4px;">Lec</span>
            `;
        } else {
            cell.innerHTML = '';
        }
        const picker = document.getElementById('course-slot-picker');
        if (picker) picker.style.display = 'none';
    }
    window.selectCourseForCell = selectCourseForCell;
    window.openCoursePicker = openCoursePicker;

    closeEditorBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (digitalEditorPage) {
                digitalEditorPage.classList.remove('active');
                const schedulesSection = document.getElementById('schedules');
                if (schedulesSection) schedulesSection.classList.add('active');
            }
        });
    });

    const uploadScheduleForm = document.getElementById('upload-schedule-form');
    const scheduleDropZone = document.getElementById('schedule-drop-zone');
    const scheduleFileInput = document.getElementById('actual-schedule-file');
    const scheduleFileName = document.getElementById('schedule-file-name');

    if (scheduleDropZone && scheduleFileInput) {
        scheduleDropZone.addEventListener('click', () => scheduleFileInput.click());

        scheduleFileInput.addEventListener('change', () => {
            const file = scheduleFileInput.files[0];
            if (file) {
                scheduleFileName.textContent = file.name;
                scheduleFileName.style.color = 'var(--primary)';
                scheduleDropZone.style.borderColor = 'var(--primary)';
                scheduleDropZone.style.background = 'rgba(48, 86, 211, 0.05)';
            }
        });

        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            scheduleDropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
        });

        ['dragenter', 'dragover'].forEach(eventName => {
            scheduleDropZone.addEventListener(eventName, () => {
                scheduleDropZone.style.borderColor = 'var(--primary)';
                scheduleDropZone.style.background = 'rgba(48, 86, 211, 0.05)';
            });
        });

        ['dragleave', 'drop'].forEach(eventName => {
            scheduleDropZone.addEventListener(eventName, () => {
                if (!scheduleFileInput.files.length) {
                    scheduleDropZone.style.borderColor = '#cbd5e1';
                    scheduleDropZone.style.background = '#f8fafc';
                }
            });
        });

        scheduleDropZone.addEventListener('drop', (e) => {
            const dt = e.dataTransfer;
            const files = dt.files;
            if (files.length) {
                scheduleFileInput.files = files;
                const file = files[0];
                scheduleFileName.textContent = file.name;
                scheduleFileName.style.color = 'var(--primary)';
            }
        });
    }

    if (uploadScheduleForm) {
        uploadScheduleForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const submitBtn = document.getElementById('submit-schedule-btn');
            const progressContainer = document.getElementById('upload-progress-container');
            const progressBar = document.getElementById('upload-progress-bar');
            const progressPercent = document.getElementById('upload-percentage');
            const statusText = document.getElementById('upload-status-text');

            const formData = new FormData();
            formData.append('type', document.getElementById('schedule-type-input').value);

            // Get selected academic years
            const years = Array.from(document.querySelectorAll('input[name="academic_year"]:checked')).map(cb => cb.value);
            formData.append('academic_years', JSON.stringify(years));

            // Get selected faculties and departments from our tags/state
            formData.append('faculties', JSON.stringify(selectedScheduleFaculties));
            formData.append('departments', JSON.stringify(selectedScheduleDepartments));

            const fileItem = scheduleFileInput.files[0];
            if (!fileItem) {
                alert('Please select a file to upload');
                return;
            }
            formData.append('file', fileItem);

            try {
                submitBtn.disabled = true;
                progressContainer.style.display = 'block';
                statusText.textContent = 'Uploading...';

                // We use XMLHttpRequest to track progress since fetch doesn't support it easily
                const xhr = new XMLHttpRequest();
                xhr.open('POST', `${API_BASE_URL}/schedules/upload`, true);
                xhr.setRequestHeader('Authorization', `Bearer ${localStorage.getItem('token')}`);

                xhr.upload.onprogress = (event) => {
                    if (event.lengthComputable) {
                        const percent = Math.round((event.loaded / event.total) * 100);
                        progressBar.style.width = percent + '%';
                        progressPercent.textContent = percent + '%';
                    }
                };

                xhr.onload = function () {
                    const response = JSON.parse(xhr.responseText);
                    if (xhr.status >= 200 && xhr.status < 300 && response.success) {
                        statusText.textContent = 'Completed!';
                        statusText.style.color = '#16a34a';
                        setTimeout(() => {
                            if (scheduleModal) scheduleModal.classList.remove('show');
                            uploadScheduleForm.reset();
                            progressContainer.style.display = 'none';
                            submitBtn.disabled = false;

                            // Reset file UI
                            scheduleFileName.textContent = 'Supported: .xlsx, .docx, .pdf';
                            scheduleFileName.style.color = 'var(--text-muted)';
                            scheduleDropZone.style.borderColor = '#cbd5e1';
                            scheduleDropZone.style.background = '#f8fafc';

                            // Refresh schedules list
                            fetchSchedules();

                            // Trigger dashboard update if needed
                            updateDashboardStats();
                        }, 1500);
                    } else {
                        throw new Error(response.message || 'Upload failed');
                    }
                };

                xhr.onerror = function () {
                    throw new Error('Network error during upload');
                };

                xhr.send(formData);

            } catch (error) {
                console.error('Upload Error:', error);
                alert('Failed to upload schedule: ' + error.message);
                submitBtn.disabled = false;
                progressContainer.style.display = 'none';
            }
        });
    }

    // Create Schedule Modal Logic
    const createScheduleModal = document.getElementById('create-schedule-modal');
    const openCreateScheduleModalBtn = document.getElementById('open-create-schedule-modal');
    const closeCreateScheduleModalBtns = document.querySelectorAll('.close-create-schedule-modal, .close-create-schedule-modal-btn');

    const openCreateScheduleModalHandler = async () => {
        if (createScheduleModal) createScheduleModal.classList.add('show');

        // Progressive disclosure: Show only if previous value is set
        const faculty = document.getElementById('create-schedule-faculty-input').value;
        const dept = document.getElementById('create-schedule-department-input').value;
        const year = document.getElementById('create-schedule-year-input').value;
        const sem = document.getElementById('create-schedule-semester-input').value;

        document.getElementById('create-schedule-department-wrapper').style.display = faculty ? 'block' : 'none';
        document.getElementById('create-schedule-year-wrapper').style.display = dept ? 'block' : 'none';
        document.getElementById('create-schedule-semester-wrapper').style.display = year ? 'block' : 'none';
        document.getElementById('create-schedule-section-wrapper').style.display = sem ? 'block' : 'none';

        await populateCreateScheduleDropdowns();
    };

    if (openCreateScheduleModalBtn) openCreateScheduleModalBtn.addEventListener('click', openCreateScheduleModalHandler);

    closeCreateScheduleModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (createScheduleModal) createScheduleModal.classList.remove('show');
        });
    });

    window.addEventListener('click', (e) => {
        if (createScheduleModal && e.target === createScheduleModal) {
            createScheduleModal.classList.remove('show');
        }
    });

    const createScheduleForm = document.getElementById('create-schedule-form');
    if (createScheduleForm) {
        createScheduleForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const submitBtn = document.getElementById('submit-create-schedule-btn');
            const year = document.getElementById('create-schedule-year-input').value;
            const semester = document.getElementById('create-schedule-semester-input').value;
            const section = document.getElementById('create-schedule-section-input').value;
            const deptName = selectedCreateScheduleDepartments.length > 0 ? selectedCreateScheduleDepartments[0] : 'Unknown Dept';

            // Auto-generate title: "department + year + semester + section"
            const generatedTitle = `${deptName} - Year ${year} - Sem ${semester} - Section ${section}`;

            try {
                submitBtn.disabled = true;

                const formData = new FormData();
                formData.append('title', generatedTitle);
                formData.append('type', 'class'); // Always class schedule
                formData.append('academic_years', JSON.stringify([year]));
                formData.append('faculties', JSON.stringify(selectedCreateScheduleFaculties));
                formData.append('departments', JSON.stringify(selectedCreateScheduleDepartments));
                formData.append('sections', JSON.stringify([section]));
                formData.append('semester', semester);

                const response = await authFetch(`${API_BASE_URL}/schedules/upload`, {
                    method: 'POST',
                    body: formData
                });

                const result = await response.json();
                if (result.success) {
                    alert('Schedule created successfully!');
                    // Keep the form values for creating the next one (e.g. next section)
                    // We only close the modal if they want to, but here we'll keep it open 
                    // or just not reset so they can see what they did.
                    // For now, let's just NOT reset and NOT close automatically, or close and reopen with same values.
                    // User said "remember", implying they might want to stay or reopen later.
                    // Let's NOT reset.
                    fetchSchedules();
                } else {
                    throw new Error(result.message);
                }
            } catch (error) {
                alert('Error creating schedule: ' + error.message);
            } finally {
                submitBtn.disabled = false;
            }
        });
    }

    function renderTags(tagsArray, containerId, type) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = '';
        tagsArray.forEach(tagText => {
            let displayName = tagText;
            // Handle both regular and create variants
            const isFaculty = type === 'faculty' || type === 'create-faculty';
            const isDept = type === 'department' || type === 'create-department';

            if (isFaculty && tagText !== 'All Faculties') {
                const found = allFaculties.find(af => af.id == tagText || af.name == tagText);
                if (found) displayName = found.name;
            } else if (isDept && tagText !== 'All Departments') {
                const found = allDepartments.find(ad => ad.id == tagText || ad.name == tagText);
                if (found) displayName = found.name;
            }

            const tagEl = document.createElement('span');
            tagEl.style.cssText = 'display: inline-flex; align-items: center; background: rgba(48, 86, 211, 0.1); color: var(--primary); padding: 5px 12px; border-radius: 12px; font-size: 0.85rem; font-weight: 500; border: 1px solid rgba(48, 86, 211, 0.2);';
            tagEl.innerHTML = `
                ${displayName}
                <span class="material-symbols-outlined" style="font-size: 1rem; margin-left: 6px; cursor: pointer;">close</span>
            `;
            tagEl.querySelector('.material-symbols-outlined').addEventListener('click', () => {
                removeTag(tagText, type);
            });
            container.appendChild(tagEl);
        });
    }

    async function updateScheduleDepartmentsList() {
        const deptSelect = document.getElementById('schedule-department-input');
        if (!deptSelect) return;

        deptSelect.innerHTML = '<option value="Loading...">Loading Departments...</option>';

        if (!allDepartments || allDepartments.length === 0) {
            await fetchDepartments();
        }

        deptSelect.innerHTML = '<option value="All Departments">All Departments</option>';
        if (Array.isArray(allDepartments) && allDepartments.length > 0) {
            let filteredDepts = allDepartments;
            if (selectedScheduleFaculties.length > 0 && !selectedScheduleFaculties.includes('All Faculties')) {
                // Ensure faculty_name comparison is robust
                filteredDepts = allDepartments.filter(d =>
                    d.faculty_name && selectedScheduleFaculties.includes(d.faculty_name)
                );
            }

            filteredDepts.forEach(d => {
                const opt = document.createElement('option');
                opt.value = d.name || d.id;
                opt.textContent = d.name;
                deptSelect.appendChild(opt);
            });
        }

        if (selectedScheduleFaculties.length > 0 && !selectedScheduleFaculties.includes('All Faculties')) {
            const validDeptNames = ['All Departments', ...allDepartments
                .filter(d => d.faculty_name && selectedScheduleFaculties.includes(d.faculty_name))
                .map(d => d.name || d.id)];
            selectedScheduleDepartments = selectedScheduleDepartments.filter(dept => validDeptNames.includes(dept));
            renderTags(selectedScheduleDepartments, 'schedule-department-tags', 'department');
            setupSearchableSelect('schedule-department-container', false, true);
        }
    }

    function removeTag(tagText, type) {
        if (type === 'faculty') {
            selectedScheduleFaculties = selectedScheduleFaculties.filter(v => v !== tagText);
            const facSelect = document.getElementById('schedule-faculty-input');
            if (selectedScheduleFaculties.length === 0) {
                if (facSelect) facSelect.value = 'All Faculties';
                selectedScheduleFaculties = ['All Faculties'];
            }
            renderTags(selectedScheduleFaculties, 'schedule-faculty-tags', 'faculty');
            updateScheduleDepartmentsList();
        } else if (type === 'department') {
            selectedScheduleDepartments = selectedScheduleDepartments.filter(v => v !== tagText);
            const deptSelect = document.getElementById('schedule-department-input');
            if (selectedScheduleDepartments.length === 0) {
                if (deptSelect) deptSelect.value = 'All Departments';
                selectedScheduleDepartments = ['All Departments'];
            }
            renderTags(selectedScheduleDepartments, 'schedule-department-tags', 'department');
        } else if (type === 'create-faculty') {
            selectedCreateScheduleFaculties = selectedCreateScheduleFaculties.filter(v => v !== tagText);
            const facSelect = document.getElementById('create-schedule-faculty-input');
            if (selectedCreateScheduleFaculties.length === 0) {
                if (facSelect) facSelect.value = 'All Faculties';
                selectedCreateScheduleFaculties = ['All Faculties'];
            }
            renderTags(selectedCreateScheduleFaculties, 'create-schedule-faculty-tags', 'create-faculty');
            updateCreateScheduleDepartmentsList();
        } else if (type === 'create-department') {
            selectedCreateScheduleDepartments = selectedCreateScheduleDepartments.filter(v => v !== tagText);
            const deptSelect = document.getElementById('create-schedule-department-input');
            if (selectedCreateScheduleDepartments.length === 0) {
                if (deptSelect) deptSelect.value = 'All Departments';
                selectedCreateScheduleDepartments = ['All Departments'];
            }
            renderTags(selectedCreateScheduleDepartments, 'create-schedule-department-tags', 'create-department');
        }
    }

    async function populateScheduleDropdowns() {
        const facSelect = document.getElementById('schedule-faculty-input');
        if (facSelect) {
            facSelect.innerHTML = '<option value="Loading...">Loading Faculties...</option>';

            if (!allFaculties || allFaculties.length === 0) {
                await fetchFaculties();
            }

            facSelect.innerHTML = '<option value="All Faculties">All Faculties</option>';
            if (Array.isArray(allFaculties) && allFaculties.length > 0) {
                allFaculties.forEach(f => {
                    const opt = document.createElement('option');
                    opt.value = f.name || f.id;
                    opt.textContent = f.name;
                    facSelect.appendChild(opt);
                });
            }
            facSelect.value = "All Faculties";
        }

        selectedScheduleFaculties = [];
        selectedScheduleDepartments = [];
        await updateScheduleDepartmentsList();
        renderTags(selectedScheduleFaculties, 'schedule-faculty-tags', 'faculty');
        renderTags(selectedScheduleDepartments, 'schedule-department-tags', 'department');

        setupSearchableSelect('schedule-faculty-container', false, true);
        setupSearchableSelect('schedule-department-container', false, true);
    }
    window.populateScheduleDropdowns = populateScheduleDropdowns;

    const facSelect = document.getElementById('schedule-faculty-input');
    if (facSelect) {
        facSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val && !selectedScheduleFaculties.includes(val)) {
                if (val === 'All Faculties') {
                    selectedScheduleFaculties = ['All Faculties'];
                } else {
                    selectedScheduleFaculties = selectedScheduleFaculties.filter(v => v !== 'All Faculties');
                    selectedScheduleFaculties.push(val);
                }
                renderTags(selectedScheduleFaculties, 'schedule-faculty-tags', 'faculty');
                updateScheduleDepartmentsList();
            }
        });
    }

    const deptSelect = document.getElementById('schedule-department-input');
    if (deptSelect) {
        deptSelect.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val && !selectedScheduleDepartments.includes(val)) {
                if (val === 'All Departments') {
                    selectedScheduleDepartments = ['All Departments'];
                } else {
                    selectedScheduleDepartments = selectedScheduleDepartments.filter(v => v !== 'All Departments');
                    selectedScheduleDepartments.push(val);
                }
                renderTags(selectedScheduleDepartments, 'schedule-department-tags', 'department');
            }
        });
    }

    // 2. Dashboard Stats Updater
    // Create Schedule Dropdown Logic
    async function populateCreateScheduleDropdowns() {
        const facSelect = document.getElementById('create-schedule-faculty-input');
        if (facSelect) {
            facSelect.innerHTML = '<option value="Loading...">Loading Faculties...</option>';
            if (!allFaculties || allFaculties.length === 0) await fetchFaculties();

            facSelect.innerHTML = '<option value="" disabled selected hidden>Select Faculty</option>';
            allFaculties.forEach(f => {
                const opt = document.createElement('option');
                opt.value = f.name;
                opt.textContent = f.name;
                facSelect.appendChild(opt);
            });
        }
        selectedCreateScheduleFaculties = [];
        selectedCreateScheduleDepartments = [];
    }

    async function updateCreateScheduleDepartmentsList() {
        const deptSelect = document.getElementById('create-schedule-department-input');
        if (!deptSelect) return;

        deptSelect.innerHTML = '<option value="" disabled selected hidden>Select Department</option>';
        if (Array.isArray(allDepartments) && allDepartments.length > 0) {
            let filteredDepts = allDepartments;
            if (selectedCreateScheduleFaculties.length > 0) {
                filteredDepts = allDepartments.filter(d =>
                    d.faculty_name && selectedCreateScheduleFaculties.includes(d.faculty_name)
                );
            }
            filteredDepts.forEach(d => {
                const opt = document.createElement('option');
                opt.value = d.name;
                opt.textContent = d.name;
                deptSelect.appendChild(opt);
            });
        }
    }

    const createFacInput = document.getElementById('create-schedule-faculty-input');
    const createDeptWrapper = document.getElementById('create-schedule-department-wrapper');
    const createYearWrapper = document.getElementById('create-schedule-year-wrapper');
    const createSemesterWrapper = document.getElementById('create-schedule-semester-wrapper');
    const createSectionWrapper = document.getElementById('create-schedule-section-wrapper');

    if (createFacInput) {
        createFacInput.addEventListener('change', async (e) => {
            const val = e.target.value;
            if (val) {
                selectedCreateScheduleFaculties = [val];
                await updateCreateScheduleDepartmentsList();
                // Show department
                createDeptWrapper.style.display = 'block';
                // Hide subsequent
                createYearWrapper.style.display = 'none';
                createSemesterWrapper.style.display = 'none';
                createSectionWrapper.style.display = 'none';
                // Reset subsequent values
                document.getElementById('create-schedule-department-input').value = "";
                document.getElementById('create-schedule-year-input').value = "";
                document.getElementById('create-schedule-semester-input').value = "";
                document.getElementById('create-schedule-section-input').value = "";
            }
        });
    }

    async function updateCreateScheduleSectionsList() {
        if (selectedCreateScheduleDepartments.length === 0) return;
        const deptName = selectedCreateScheduleDepartments[0];
        const dept = allDepartments.find(d => d.name === deptName);
        if (!dept) return;

        const sectionSelect = document.getElementById('create-schedule-section-input');
        if (!sectionSelect) return;

        sectionSelect.innerHTML = '<option value="" disabled selected hidden>Loading...</option>';
        try {
            const response = await authFetch(`${API_BASE_URL}/departments/${dept.id}/sections`);
            const result = await response.json();
            if (result.success) {
                sectionSelect.innerHTML = '<option value="" disabled selected hidden>Select Section</option>';
                if (result.data.length > 0) {
                    result.data.forEach(s => {
                        const opt = document.createElement('option');
                        opt.value = s;
                        opt.textContent = s.startsWith('Section') ? s : `Section ${s}`;
                        sectionSelect.appendChild(opt);
                    });
                } else {
                    sectionSelect.innerHTML = '<option value="" disabled selected hidden>No sections found</option>';
                }
            }
        } catch (error) {
            console.error('Error fetching sections:', error);
            sectionSelect.innerHTML = '<option value="" disabled selected hidden>Error loading sections</option>';
        }
    }

    const createDeptInput = document.getElementById('create-schedule-department-input');
    if (createDeptInput) {
        createDeptInput.addEventListener('change', async (e) => {
            const val = e.target.value;
            if (val) {
                selectedCreateScheduleDepartments = [val];
                // Prefetch sections
                await updateCreateScheduleSectionsList();
                // Show year
                createYearWrapper.style.display = 'block';
                // Hide subsequent
                createSemesterWrapper.style.display = 'none';
                createSectionWrapper.style.display = 'none';
                // Reset subsequent
                document.getElementById('create-schedule-year-input').value = "";
                document.getElementById('create-schedule-semester-input').value = "";
                document.getElementById('create-schedule-section-input').value = "";
            }
        });
    }

    const createYearInput = document.getElementById('create-schedule-year-input');
    if (createYearInput) {
        createYearInput.addEventListener('change', (e) => {
            if (e.target.value) {
                // Show semester
                createSemesterWrapper.style.display = 'block';
                // Hide section
                createSectionWrapper.style.display = 'none';
                // Reset subsequent
                document.getElementById('create-schedule-semester-input').value = "";
                document.getElementById('create-schedule-section-input').value = "";
            }
        });
    }

    const createSemesterInput = document.getElementById('create-schedule-semester-input');
    if (createSemesterInput) {
        createSemesterInput.addEventListener('change', (e) => {
            if (e.target.value) {
                // Show section
                createSectionWrapper.style.display = 'block';
                // Reset section
                document.getElementById('create-schedule-section-input').value = "";
            }
        });
    }

    async function updateDashboardStats() {
        try {
            const response = await authFetch(`${API_BASE_URL}/system/stats`);
            const result = await response.json();
            if (result.success) {
                const stats = result.data;

                // Update by ID for precision
                const totalUsersValue = document.getElementById('total-users-value');
                if (totalUsersValue) totalUsersValue.textContent = stats.totalUsers.toLocaleString();

                const activeUsersValue = document.getElementById('active-users-value');
                if (activeUsersValue) {
                    activeUsersValue.innerHTML = `${stats.activeSessions} <span style="font-size: 0.8rem; font-weight: normal; color: var(--text-muted);">users online now</span>`;
                }

                // Update storage usage
                updateDiskStorage(stats.storage);

                // Update Sector breakdown chart
                updateChartsWithData(stats.deptBreakdown);

                // Update Engagement Chart with real data
                if (stats.engagement && typeof engagementChartInstance !== 'undefined' && engagementChartInstance) {
                    chartDataMap.day = stats.engagement.day;
                    chartDataMap.week = stats.engagement.week;
                    chartDataMap.month = stats.engagement.month;

                    const activeToggle = document.querySelector('.toggle-btn.active');
                    const range = activeToggle ? activeToggle.getAttribute('data-range') : 'day';
                    const selectedData = chartDataMap[range];

                    engagementChartInstance.data.labels = selectedData.labels;
                    engagementChartInstance.data.datasets[0].data = selectedData.data;
                    engagementChartInstance.update();
                }

                // --- Update Reports Section Analytics ---
                const reportCompletionText = document.getElementById('report-completion-text');
                if (reportCompletionText) {
                    const rate = stats.completionRate || 0;
                    reportCompletionText.textContent = rate + '%';
                    const bar = document.getElementById('report-completion-bar');
                    if (bar) bar.style.width = rate + '%';
                }

                const reportActiveUsersText = document.getElementById('report-active-users-text');
                if (reportActiveUsersText) {
                    const activePercent = stats.totalUsers > 0 ? Math.round((stats.activeSessions / stats.totalUsers) * 100) : 0;
                    reportActiveUsersText.textContent = activePercent + '%';
                    const bar = document.getElementById('report-active-users-bar');
                    if (bar) bar.style.width = activePercent + '%';
                }
            }
        } catch (error) {
            console.error('Error updating stats:', error);
        }
    }

    // Dynamic Disk Storage Updater
    const updateDiskStorage = (data = null) => {
        const USED_STORAGE_GB = data ? data.usedGB : 340;
        const TOTAL_STORAGE_GB = data ? data.totalGB : 500;

        const percentage = Math.round((USED_STORAGE_GB / TOTAL_STORAGE_GB) * 100);

        const diskPercentageEl = document.getElementById('disk-percentage');
        const diskProgressEl = document.getElementById('disk-progress');
        const diskTextEl = document.getElementById('disk-text');

        // Update dashboard-wide if elements exist
        if (diskPercentageEl && diskProgressEl && diskTextEl) {
            diskPercentageEl.textContent = `${percentage}%`;
            diskProgressEl.style.width = `${percentage}%`;
            diskTextEl.textContent = `${USED_STORAGE_GB}GB / ${TOTAL_STORAGE_GB}GB Used`;

            const breakdownEl = document.getElementById('storage-breakdown');
            if (breakdownEl && data) {
                breakdownEl.textContent = `Assessments: ${data.assessmentsGB}GB | Materials: ${data.othersGB}GB`;
            }
        }

        // Also update settings section stat card if it exists
        const settingsStorageText = document.getElementById('settings-storage-text');
        if (settingsStorageText) {
            settingsStorageText.textContent = `${USED_STORAGE_GB} GB / ${TOTAL_STORAGE_GB} GB (${percentage}%)`;
            const settingsBar = document.getElementById('settings-storage-bar');
            if (settingsBar) settingsBar.style.width = `${percentage}%`;
        }
    };

    updateDiskStorage();

    // 3. User Data & Pagination Logic
    let filteredUsers = [];
    let currentPage = 1;
    const itemsPerPage = 10;

    const searchInput = document.getElementById('user-search');
    const roleFilter = document.getElementById('role-filter');
    const statusFilter = document.getElementById('status-filter');
    const usersTableBody = document.getElementById('users-table-body');
    const paginationText = document.getElementById('pagination-text');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');

    // Dashboard Click Listeners
    const totalUsersCard = document.getElementById('total-users-card');
    const activeUsersCard = document.getElementById('active-users-card');

    if (totalUsersCard) {
        totalUsersCard.addEventListener('click', () => {
            const usersTab = document.querySelector('.nav-item[data-target="users"]');
            if (usersTab) {
                usersTab.click();
                if (statusFilter) statusFilter.value = 'all';
                if (searchInput) searchInput.value = '';
                filterUsers();
            }
        });
    }

    // Online Users Modal Logic
    const onlineUsersModal = document.getElementById('online-users-modal');
    const onlineUsersTableBody = document.getElementById('online-users-table-body');
    const onlineUsersEmpty = document.getElementById('online-users-empty');
    const onlineCountFooter = document.getElementById('online-count-footer');
    const closeOnlineModalBtns = document.querySelectorAll('.close-online-users-modal, .close-online-users-modal-btn');

    if (activeUsersCard) {
        activeUsersCard.addEventListener('click', async () => {
            // Force table state to loading while we fetch real active users
            if (onlineCountFooter) onlineCountFooter.textContent = 'Loading precise online data...';

            let realActiveUserIds = new Set();
            try {
                // Fetch recent logs to determine EXACTLY who is active
                const logsRes = await authFetch(`${API_BASE_URL}/system/logs`);
                const logsData = await logsRes.json();
                if (logsData.success) {
                    const activeTimeLimit = new Date(Date.now() - 15 * 60 * 1000); // 15 mins window
                    logsData.data.forEach(log => {
                        if (new Date(log.created_at) > activeTimeLimit && log.user_id) {
                            realActiveUserIds.add(log.user_id);
                        }
                    });
                }
            } catch (err) {
                console.error("Error fetching real time active logs:", err);
            }

            // Include users derived from real API activity, along with any backend-flagged is_online 
            const onlineUsers = usersData.filter(u => u.is_online || realActiveUserIds.has(u.id) || (u.isOnline && u.role.toLowerCase() === 'admin')); // Keep some admins online for demo

            // Ensure we show any explicitly selected active users (if mocked for demo purposes)
            // But if we found real users, prioritize them + students!
            if (realActiveUserIds.size > 0) {
                usersData.forEach(u => {
                    if (realActiveUserIds.has(u.id)) {
                        u.isOnline = true;
                        if (!onlineUsers.includes(u)) onlineUsers.push(u);
                    }
                });
            }

            if (onlineUsersTableBody) {
                onlineUsersTableBody.innerHTML = '';
                if (onlineUsers.length === 0) {
                    if (onlineUsersEmpty) onlineUsersEmpty.style.display = 'block';
                    if (onlineUsersTableBody.closest('.table-card')) onlineUsersTableBody.closest('.table-card').style.display = 'none';
                } else {
                    if (onlineUsersEmpty) onlineUsersEmpty.style.display = 'none';
                    if (onlineUsersTableBody.closest('.table-card')) onlineUsersTableBody.closest('.table-card').style.display = 'block';

                    onlineUsers.forEach(user => {
                        const tr = document.createElement('tr');
                        tr.innerHTML = `
                            <td style="padding-left: 20px;">
                                <div class="user-info-cell">
                                    <img src="https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=${user.avatarBg}&color=${user.avatarColor}&rounded=true" alt="Avatar" class="avatar-sm">
                                    <span class="user-name">${user.name}</span>
                                </div>
                            </td>
                            <td><span class="badge ${user.roleClass}">${user.role}</span></td>
                            <td class="text-muted">${user.dept}</td>
                            <td style="text-align: center;"><span class="badge status-online">Online</span></td>
                        `;
                        onlineUsersTableBody.appendChild(tr);
                    });
                }
            }
            if (onlineCountFooter) {
                onlineCountFooter.textContent = `${onlineUsers.length} Users Online`;
            }
            if (onlineUsersModal) onlineUsersModal.classList.add('show');
        });
    }

    closeOnlineModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (onlineUsersModal) onlineUsersModal.classList.remove('show');
        });
    });

    window.addEventListener('click', (e) => {
        if (onlineUsersModal && e.target === onlineUsersModal) {
            onlineUsersModal.classList.remove('show');
        }
    });

    async function fetchUsers() {
        try {
            // Determine real online users from logs first to avoid mocking
            let realActiveUserIds = new Set();
            try {
                const logsRes = await authFetch(`${API_BASE_URL}/system/logs`);
                const logsData = await logsRes.json();
                if (logsData.success) {
                    const activeTimeLimit = new Date(Date.now() - 15 * 60 * 1000);
                    logsData.data.forEach(log => {
                        if (new Date(log.created_at) > activeTimeLimit && log.user_id) {
                            realActiveUserIds.add(log.user_id);
                        }
                    });
                }
            } catch (e) { console.error("Online status sync failed:", e); }

            const response = await authFetch(`${API_BASE_URL}/users`);
            const result = await response.json();
            if (result.success) {
                usersData = result.data.map(u => {
                    const isOnline = u.is_online || realActiveUserIds.has(u.id);
                    const accountStatus = u.account_status || (u.is_active ? 'active' : 'suspended');
                    let status, statusClass;
                    if (isOnline && accountStatus === 'active') {
                        status = 'Online'; statusClass = 'status-online';
                    } else if (accountStatus === 'pending') {
                        status = 'Pending'; statusClass = 'status-pending';
                    } else if (accountStatus === 'suspended') {
                        status = 'Suspended'; statusClass = 'status-suspended';
                    } else {
                        status = 'Active'; statusClass = 'status-active';
                    }
                    return {
                        id: u.id,
                        title: u.title || '-',
                        first_name: u.first_name || '-',
                        middle_name: u.middle_name || '-',
                        last_name: u.last_name || '-',
                        department_id: u.department_id || '-',
                        name: `${u.first_name || ''} ${u.middle_name || ''}`.replace(/\s+/g, ' ').trim() || 'Unknown',
                        email: u.email,
                        role: u.role ? (u.role.charAt(0).toUpperCase() + u.role.slice(1)) : 'Student',
                        roleClass: u.role === 'admin' ? 'role-admin' : (u.role === 'instructor' ? 'role-instructor' : 'role-student'),
                        dept: u.department_name || '-',
                        faculty: u.faculty_name || '-',
                        year: u.year || '-',
                        section: u.section || '-',
                        institutional_id: u.institutional_id || '',
                        phone_number: u.phone_number || '',
                        recovery_email: u.recovery_email || '',
                        gpa: u.gpa || null,
                        created_at: u.created_at,
                        isOnline,
                        accountStatus,
                        status,
                        statusClass,
                        avatarBg: 'dcfce7',
                        avatarColor: '166534'
                    };
                });
                filterUsers();
                if (typeof updateStatusPieChart === 'function') updateStatusPieChart(usersData);
            }
        } catch (error) {
            console.error('Error fetching users:', error);
        }
    }

    async function fetchDepartments() {
        try {
            const response = await authFetch(`${API_BASE_URL}/departments`);
            const result = await response.json();
            if (result.success) {
                allDepartments = result.data;
                const depDataList = document.getElementById('department-options');
                if (depDataList) {
                    depDataList.innerHTML = '';
                    result.data.forEach(d => {
                        const opt = document.createElement('option');
                        opt.value = d.name;
                        depDataList.appendChild(opt);
                    });
                }

                const courseDeptSelect = document.getElementById('course-dept');
                const deptFilterSelect = document.getElementById('dept-filter');

                if (courseDeptSelect) {
                    courseDeptSelect.innerHTML = '<option value="">Select Department...</option>';
                    result.data.forEach(d => {
                        const opt = document.createElement('option');
                        opt.value = d.name;
                        opt.textContent = d.name;
                        courseDeptSelect.appendChild(opt);
                    });
                }

                if (deptFilterSelect) {
                    deptFilterSelect.innerHTML = '<option value="all">All Departments</option>';
                    result.data.forEach(d => {
                        const opt = document.createElement('option');
                        opt.value = d.name;
                        opt.textContent = d.name;
                        deptFilterSelect.appendChild(opt);
                    });
                }

                renderDepartments();
                populateDeptDatalist();
            }
        } catch (error) {
            console.error('Error fetching departments:', error);
        }
    }

    function renderDepartments() {
        const gridContainer = document.getElementById('departments-grid-container');
        if (!gridContainer) return;

        const facultyFilter = document.getElementById('dept-section-faculty-filter');
        const selectedFaculty = facultyFilter ? facultyFilter.value : 'all';

        // Sort departments alphabetically
        const sortedDepartments = [...allDepartments].sort((a, b) => a.name.localeCompare(b.name));

        const filteredDepts = sortedDepartments.filter(d => {
            if (selectedFaculty === 'all') return true;
            return d.faculty_name === selectedFaculty;
        });

        const addNewRowHtml = '';

        const rowsHtml = filteredDepts.map(dept => {
            const staffCount = usersData.filter(u => u.dept === dept.name && ['Admin', 'Instructor', 'Administrator'].includes(u.role)).length;
            const studentCount = usersData.filter(u => u.dept === dept.name && u.role === 'Student').length;

            return `
            <div class="department-row" onclick="showDepartmentDetails('${dept.id}')">
                <div class="dept-info-main">
                    <div class="dept-icon-circle" style="background: rgba(48, 86, 211, 0.1); color: var(--primary);">
                        <span class="material-symbols-outlined">category</span>
                    </div>
                    <div class="dept-details">
                        <h3 class="dept-name-text">${dept.name}</h3>
                        <p class="dept-faculty-text text-muted">${dept.faculty_name || 'N/A'}</p>
                    </div>
                </div>
                
                <div class="dept-stats-row">
                    <div class="dept-stat-pill">
                        <span class="material-symbols-outlined">badge</span>
                        <span class="pill-label">Instructors:</span>
                        <span class="pill-value">${staffCount || 0}</span>
                    </div>
                    <div class="dept-stat-pill">
                        <span class="material-symbols-outlined">group</span>
                        <span class="pill-label">Students:</span>
                        <span class="pill-value">${studentCount || 0}</span>
                    </div>
                </div>

                <div class="dept-actions-area">
                    <button class="icon-btn edit-dept" title="Edit Department" onclick="event.stopPropagation(); openEditDepartmentModal('${dept.id}')">
                        <span class="material-symbols-outlined">edit_note</span>
                    </button>
                    <span class="material-symbols-outlined chevron">chevron_right</span>
                </div>
            </div>`;
        }).join('');

        gridContainer.innerHTML = addNewRowHtml + rowsHtml;
    }

    window.showDepartmentDetails = function (deptId) {
        const dept = allDepartments.find(d => d.id === deptId);
        if (!dept) return;

        const staffCount = usersData.filter(u => u.dept === dept.name && ['Admin', 'Instructor', 'Administrator'].includes(u.role)).length;
        const studentCount = usersData.filter(u => u.dept === dept.name && u.role === 'Student').length;

        document.getElementById('dept-detail-title').textContent = dept.name;
        document.getElementById('dept-detail-faculty').textContent = dept.faculty_name || 'N/A';
        document.getElementById('dept-detail-head').innerHTML = `
            <span class="material-symbols-outlined" style="font-size: 1.2rem; color: var(--primary);">person</span>
            ${dept.person_in_charge || 'No Head Appointed'}
        `;
        document.getElementById('dept-detail-desc').textContent = dept.description || 'No description available for this department.';
        document.getElementById('dept-detail-staff-count').textContent = `${staffCount} Instructors`;
        document.getElementById('dept-detail-student-count').textContent = `${studentCount} Enrolled`;

        const modal = document.getElementById('dept-details-modal');
        modal.classList.add('show');

        // Setup "View Users" button
        const viewUsersBtn = document.getElementById('view-dept-users-btn');
        viewUsersBtn.onclick = () => {
            modal.classList.remove('show');
            navigateToUsersTabAndFilter(dept.name);
        };
    };

    // Department Modal Close Logic
    const closeDeptModalBtns = document.querySelectorAll('.close-dept-modal, .close-dept-modal-btn');
    closeDeptModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById('dept-details-modal').classList.remove('show');
        });
    });

    window.addEventListener('click', (e) => {
        const modal = document.getElementById('dept-details-modal');
        if (e.target === modal) {
            modal.classList.remove('show');
        }
    });

    async function fetchFaculties() {
        try {
            const response = await authFetch(`${API_BASE_URL}/departments/faculties`);
            const result = await response.json();
            if (result.success) {
                allFaculties = result.data;
                const deptSectionFacultyList = document.getElementById('dept-section-faculty-filter');
                if (deptSectionFacultyList) {
                    deptSectionFacultyList.innerHTML = '<option value="all">All Faculties</option>';
                    allFaculties.forEach(f => {
                        const opt = document.createElement('option');
                        opt.value = f.name;
                        opt.textContent = f.name;
                        deptSectionFacultyList.appendChild(opt);
                    });
                }

                const deptFacultyList = document.getElementById('dept-faculty');
                const editDeptFacultyList = document.getElementById('edit-dept-faculty');

                if (deptFacultyList) {
                    deptFacultyList.innerHTML = '<option value="">Select Faculty...</option>';
                    allFaculties.forEach(f => {
                        const opt = document.createElement('option');
                        opt.value = f.id;
                        opt.textContent = f.name;
                        deptFacultyList.appendChild(opt);
                    });
                }

                if (editDeptFacultyList) {
                    editDeptFacultyList.innerHTML = '<option value="">Select Faculty...</option>';
                    allFaculties.forEach(f => {
                        const opt = document.createElement('option');
                        opt.value = f.id;
                        opt.textContent = f.name;
                        editDeptFacultyList.appendChild(opt);
                    });
                }

                // Main User Filter
                const userFacultyFilter = document.getElementById('faculty-filter');
                if (userFacultyFilter) {
                    userFacultyFilter.innerHTML = '<option value="all">All Faculties</option>';
                    allFaculties.forEach(f => {
                        const opt = document.createElement('option');
                        opt.value = f.name;
                        opt.textContent = f.name;
                        userFacultyFilter.appendChild(opt);
                    });
                }

                // Create User Modal Dropdown
                const userFacultyInput = document.getElementById('faculty-input');
                if (userFacultyInput) {
                    userFacultyInput.innerHTML = '<option value="" disabled selected hidden>Select Faculty...</option>';
                    allFaculties.forEach(f => {
                        const opt = document.createElement('option');
                        opt.value = f.id;
                        opt.textContent = f.name;
                        userFacultyInput.appendChild(opt);
                    });
                }

                renderFaculties();
            }
        } catch (error) {
            console.error('Error fetching faculties:', error);
        }
    }

    function renderFaculties() {
        const tableBody = document.getElementById('faculties-table-body');
        if (!tableBody) return;

        tableBody.innerHTML = allFaculties.map(f => `
            <tr>
                <td>${f.id}</td>
                <td><strong>${f.name}</strong></td>
                <td>${f.institution_name || 'Main University'}</td>
                <td style="text-align: center;">
                    <button class="btn btn-secondary btn-sm" onclick="openEditFacultyModal('${f.id}')">Edit</button>
                </td>
            </tr>
        `).join('');
    }

    let allSchedules = [];
    async function fetchSchedules() {
        try {
            const response = await authFetch(`${API_BASE_URL}/schedules`);
            const result = await response.json();
            if (result.success) {
                allSchedules = result.data;
                renderSchedules();
            }
        } catch (error) {
            console.error('Error fetching schedules:', error);
        }
    }

    async function deleteScheduleHandler(id) {
        if (!confirm('Are you sure you want to delete this schedule? This action cannot be undone.')) return;

        try {
            const response = await authFetch(`${API_BASE_URL}/schedules/${id}`, {
                method: 'DELETE'
            });
            const result = await response.json();
            if (result.success) {
                alert('Schedule deleted successfully');
                fetchSchedules();
                updateDashboardStats();
            } else {
                alert('Error deleting schedule: ' + result.message);
            }
        } catch (error) {
            console.error('Error deleting schedule:', error);
            alert('Error deleting schedule');
        }
    }
    window.deleteScheduleHandler = deleteScheduleHandler;

    function renderSchedules() {
        const container = document.getElementById('schedules-list-container');
        if (!container) return;

        if (allSchedules.length === 0) {
            container.innerHTML = `
                <div class="card" style="padding: 40px; text-align: center;">
                    <span class="material-symbols-outlined"
                        style="font-size: 3rem; color: var(--text-muted); margin-bottom: 15px; display: block;">calendar_view_day</span>
                    <h3 style="margin-bottom: 8px;">No Schedules Found</h3>
                    <p class="text-muted">Manage university class schedules and examination timetables here.</p>
                </div>
            `;
            return;
        }

        let html = `
            <div class="card table-card">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Type</th>
                            <th>Target</th>
                            <th>Academic Years</th>
                            <th>Uploaded At</th>
                            <th style="text-align: center;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        allSchedules.forEach(s => {
            const date = new Date(s.created_at).toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });

            const facultyDisplayNames = s.faculties ? s.faculties.map(f => {
                if (f === 'All Faculties') return f;
                const found = allFaculties.find(af => af.id == f || af.name == f);
                return found ? found.name : f;
            }) : [];

            const departmentDisplayNames = s.departments ? s.departments.map(d => {
                if (d === 'All Departments') return d;
                const found = allDepartments.find(ad => ad.id == d || ad.name == d);
                return found ? found.name : d;
            }) : [];

            const facultyText = facultyDisplayNames.includes('All Faculties') ? 'All Faculties' : (facultyDisplayNames.length > 0 ? facultyDisplayNames.join(', ') : '-');
            const deptText = departmentDisplayNames.includes('All Departments') ? 'All Departments' : (departmentDisplayNames.length > 0 ? departmentDisplayNames.join(', ') : '-');

            const isDigital = s.file_path === 'DIGITAL_ENTRY';

            html += `
                <tr>
                    <td>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span class="material-symbols-outlined" style="color: var(--primary); font-size: 1.2rem;">
                                ${isDigital ? 'edit_calendar' : (s.type === 'class' ? 'skillet' : 'assignment')}
                            </span>
                            <div>
                                <span style="text-transform: capitalize; font-weight: 600; display: block; ${isDigital ? 'cursor: pointer; color: var(--primary);' : ''}" 
                                      ${isDigital ? `onclick="openDigitalScheduleEditor('${s.id}')"` : ''}>
                                    ${s.type} Schedule
                                </span>
                                ${s.title ? `<span style="font-size: 0.75rem; color: var(--text-muted);">${s.title}</span>` : ''}
                            </div>
                        </div>
                    </td>
                    <td>
                        <div style="max-width: 250px;">
                            <div style="font-size: 0.85rem; font-weight: 500;">${facultyText}</div>
                            <div style="font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${deptText}</div>
                        </div>
                    </td>
                    <td>
                        <div style="display: flex; flex-direction: column; gap: 4px;">
                            <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                                ${s.academic_years ? s.academic_years.map(y => `<span class="badge" style="background: #e0f2fe; color: #0369a1;">Year ${y}</span>`).join('') : '-'}
                                ${s.semester ? `<span class="badge" style="background: #fef3c7; color: #92400e;">Sem ${s.semester}</span>` : ''}
                            </div>
                            <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                                ${s.sections && s.sections.length > 0 ? s.sections.map(sec => `<span class="badge" style="background: #f0fdf4; color: #166534;">Section ${sec}</span>`).join('') : ''}
                            </div>
                        </div>
                    </td>
                    <td class="text-muted">${date}</td>
                    <td style="text-align: center;">
                        <div style="display: flex; gap: 8px; justify-content: center;">
                            ${isDigital ? `
                            <button class="btn btn-secondary btn-sm" title="Edit Digital Schedule" onclick="openDigitalScheduleEditor('${s.id}')">
                                <span class="material-symbols-outlined" style="font-size: 1.1rem;">edit_calendar</span>
                            </button>` : `
                            <a href="${API_BASE_URL.replace('/api', '')}/${s.file_path.replace(/\\/g, '/')}" target="_blank" class="btn btn-secondary btn-sm" title="View Document">
                                <span class="material-symbols-outlined" style="font-size: 1.1rem;">visibility</span>
                            </a>`}
                            <button class="btn btn-secondary btn-sm" onclick="deleteScheduleHandler('${s.id}')" style="color: #ef4444;">
                                <span class="material-symbols-outlined" style="font-size: 1.1rem;">delete</span>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        });

        html += `
                    </tbody>
                </table>
            </div>
        `;

        container.innerHTML = html;
    }

    async function fetchInstitutions() {
        try {
            const response = await authFetch(`${API_BASE_URL}/departments/institutions`);
            const result = await response.json();
            if (result.success) {
                allInstitutions = result.data;
                renderInstitutions();

                const facultyInstSelect = document.getElementById('faculty-institution-input');
                const editFacultyInstSelect = document.getElementById('edit-faculty-institution-input');

                if (facultyInstSelect) {
                    facultyInstSelect.innerHTML = '<option value="" disabled selected hidden>Select Institution...</option>';
                    allInstitutions.forEach(inst => {
                        const opt = document.createElement('option');
                        opt.value = inst.id;
                        opt.textContent = inst.name;
                        facultyInstSelect.appendChild(opt);
                    });
                }

                if (editFacultyInstSelect) {
                    editFacultyInstSelect.innerHTML = '<option value="" disabled selected hidden>Select Institution...</option>';
                    allInstitutions.forEach(inst => {
                        const opt = document.createElement('option');
                        opt.value = inst.id;
                        opt.textContent = inst.name;
                        editFacultyInstSelect.appendChild(opt);
                    });
                }
            }
        } catch (error) {
            console.error('Error fetching institutions:', error);
        }
    }

    function renderInstitutions() {
        const tableBody = document.getElementById('institutions-table-body');
        if (!tableBody) return;

        tableBody.innerHTML = allInstitutions.map(inst => `
            <tr>
                <td>${inst.id}</td>
                <td><strong>${inst.name}</strong></td>
                <td>${inst.location || 'Standard Campus'}</td>
                <td style="text-align: center;">
                    <button class="btn btn-secondary btn-sm" onclick="openEditInstitutionModal('${inst.id}')">Edit</button>
                </td>
            </tr>
        `).join('');
    }

    // --- 3. Filtering Logic ---
    const facultyFilter = document.getElementById('faculty-filter');
    const deptFilter = document.getElementById('dept-filter');
    const yearFilter = document.getElementById('year-filter');
    const sectionFilter = document.getElementById('section-filter');
    const alphabetFilter = document.getElementById('alphabet-filter');
    const timeFilter = document.getElementById('time-filter');
    const resetBtn = document.getElementById('reset-filters');

    function filterUsers() {
        const query = searchInput ? searchInput.value.toLowerCase() : '';
        const role = roleFilter ? roleFilter.value.toLowerCase() : 'all';
        const status = statusFilter ? statusFilter.value.toLowerCase() : 'all';
        const faculty = facultyFilter ? facultyFilter.value : 'all';
        const dept = deptFilter ? deptFilter.value : 'all';
        const year = yearFilter ? yearFilter.value : 'all';
        const section = sectionFilter ? sectionFilter.value : 'all';
        const alphabet = alphabetFilter ? alphabetFilter.value : 'all';
        const time = timeFilter ? timeFilter.value : 'all';

        filteredUsers = usersData.filter(user => {
            const matchSearch = user.name.toLowerCase().includes(query) ||
                user.email.toLowerCase().includes(query) ||
                (user.institutional_id && user.institutional_id.toLowerCase().includes(query));
            const matchRole = role === 'all' || user.role.toLowerCase() === role;
            const matchStatus = status === 'all' ||
                (status === 'online' && user.isOnline) ||
                (status === 'active' && user.status === 'Active') ||
                (status === 'pending' && user.status === 'Pending') ||
                (status === 'suspended' && user.status === 'Suspended');
            const matchFaculty = faculty === 'all' || user.faculty === faculty;
            const matchDept = dept === 'all' || user.dept === dept;
            const matchYear = year === 'all' || String(user.year) === year;
            const matchSection = section === 'all' || user.section === section;

            return matchSearch && matchRole && matchStatus && matchFaculty && matchDept && matchYear && matchSection;
        });

        // Alphabet sorting
        if (alphabet !== 'all') {
            filteredUsers.sort((a, b) => {
                if (alphabet === 'A-Z') return a.name.localeCompare(b.name);
                if (alphabet === 'Z-A') return b.name.localeCompare(a.name);
                return 0;
            });
        }

        // Time sorting
        if (time !== 'all') {
            filteredUsers.sort((a, b) => {
                // If we have actual creation date use that, else use id as proxy
                const dateA = a.created_at ? new Date(a.created_at) : a.id;
                const dateB = b.created_at ? new Date(b.created_at) : b.id;
                if (time === 'newest') return dateB > dateA ? 1 : -1;
                if (time === 'oldest') return dateA > dateB ? 1 : -1;
                return 0;
            });
        }

        currentPage = 1;
        renderUserTable();
    }

    // Event Listeners for Filters
    if (searchInput) searchInput.addEventListener('input', filterUsers);
    if (roleFilter) roleFilter.addEventListener('change', filterUsers);
    const deptSectionFacultyFilter = document.getElementById('dept-section-faculty-filter');
    if (deptSectionFacultyFilter) {
        deptSectionFacultyFilter.addEventListener('change', renderDepartments);
    }

    if (statusFilter) statusFilter.addEventListener('change', filterUsers);
    if (alphabetFilter) alphabetFilter.addEventListener('change', filterUsers);
    if (timeFilter) timeFilter.addEventListener('change', filterUsers);

    if (facultyFilter) {
        facultyFilter.addEventListener('change', () => {
            // Dependent Department Filter Update
            if (facultyFilter.value === 'all') {
                // reset dept filter options to all depts
                deptFilter.innerHTML = '<option value="all">All Departments</option>';
                allDepartments.forEach(d => {
                    const opt = document.createElement('option');
                    opt.value = d.name;
                    opt.textContent = d.name;
                    deptFilter.appendChild(opt);
                });
            } else {
                const filteredDepts = allDepartments.filter(d => d.faculty_name === facultyFilter.value);
                deptFilter.innerHTML = '<option value="all">All Departments</option>';
                filteredDepts.forEach(d => {
                    const opt = document.createElement('option');
                    opt.value = d.name;
                    opt.textContent = d.name;
                    deptFilter.appendChild(opt);
                });
            }
            filterUsers();
        });
    }
    if (deptFilter) deptFilter.addEventListener('change', filterUsers);
    if (yearFilter) yearFilter.addEventListener('change', filterUsers);
    if (sectionFilter) sectionFilter.addEventListener('change', filterUsers);

    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            if (roleFilter) roleFilter.value = 'all';
            if (statusFilter) statusFilter.value = 'all';
            if (facultyFilter) facultyFilter.value = 'all';
            if (deptFilter) {
                deptFilter.value = 'all';
                // Trigger faculty filter change to reset depts if needed
                facultyFilter.dispatchEvent(new Event('change'));
            }
            if (yearFilter) yearFilter.value = 'all';
            if (sectionFilter) sectionFilter.value = 'all';
            if (alphabetFilter) alphabetFilter.value = 'all';
            if (timeFilter) timeFilter.value = 'all';
            filterUsers();
        });
    }

    function renderUserTable() {
        if (!usersTableBody) return;

        // Apply fade-out
        usersTableBody.style.opacity = '0.5';

        setTimeout(() => {
            usersTableBody.innerHTML = '';

            const startIndex = (currentPage - 1) * itemsPerPage;
            const endIndex = startIndex + itemsPerPage;
            const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

            paginatedUsers.forEach(user => {
                // Find latest IP from allLogsData
                const userLogs = allLogsData.filter(l => l.user_id === user.id || l.email === user.email);
                const lastIp = userLogs.length > 0 ? userLogs[0].ip_address : 'N/A';

                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td class="checkbox-col"><input type="checkbox" class="row-checkbox" value="${user.id}"></td>
                    <td>
                        <div class="user-info-cell">
                            <img src="https://ui-avatars.com/api/?name=${encodeURIComponent(user.name)}&background=${user.avatarBg}&color=${user.avatarColor}&rounded=true" alt="Avatar" class="avatar-sm">
                            <span class="user-name clickable-name">${user.name}</span>
                        </div>
                    </td>
                    <td class="text-muted">${user.email}</td>
                    <td><span class="badge ${user.roleClass}">${user.role}</span></td>
                    <td class="text-muted dept-cell" title="${user.dept}">${user.dept}</td>
                    <td class="text-muted" style="font-family: monospace; font-size: 0.8rem;">${lastIp}</td>
                    <td><span class="badge ${user.statusClass}">${user.status}</span></td>
                `;
                usersTableBody.appendChild(tr);
            });

            // Update Pagination Text
            const totalItems = filteredUsers.length;
            const currentEnd = Math.min(endIndex, totalItems);
            const currentStart = totalItems === 0 ? 0 : startIndex + 1;

            if (paginationText) {
                paginationText.textContent = `Showing ${currentStart}-${currentEnd} of ${totalItems} users`;
            }

            // Update Buttons
            const totalPages = Math.ceil(totalItems / itemsPerPage);
            if (prevBtn) prevBtn.disabled = currentPage === 1;
            if (nextBtn) nextBtn.disabled = currentPage >= totalPages || totalPages === 0;

            // Re-attach drawer event listeners for newly injected elements
            attachDrawerListeners();
            attachCheckboxListeners();
            attachToggleListeners();

            // Apply fade-in
            usersTableBody.style.opacity = '1';
        }, 150); // 150ms structural transition
    }

    if (prevBtn) {
        prevBtn.addEventListener('click', () => {
            if (currentPage > 1) {
                currentPage--;
                renderUserTable();
            }
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', () => {
            const totalPages = Math.ceil(filteredUsers.length / itemsPerPage);
            if (currentPage < totalPages) {
                currentPage++;
                renderUserTable();
            }
        });
    }



    window.navigateToUsersTabAndFilter = function (departmentName) {
        // Activate 'users' tab
        const usersTab = document.querySelector('.nav-item[data-target="users"]');
        if (usersTab) usersTab.click();

        // Set the filter
        const searchInput = document.getElementById('user-search');
        if (searchInput) {
            searchInput.value = departmentName;
            // Trigger filter event
            searchInput.dispatchEvent(new Event('input'));
        }
    };

    if (searchInput) searchInput.addEventListener('input', filterUsers);
    if (roleFilter) roleFilter.addEventListener('change', filterUsers);

    // Initial render setup
    if (usersTableBody) {
        usersTableBody.style.transition = 'opacity 0.15s ease-in-out';
        renderUserTable();
    }

    // 4. Modal Logic
    const modal = document.getElementById('create-user-modal');
    const openModalBtn = document.getElementById('open-create-user-modal');
    const closeBtns = document.querySelectorAll('.close-modal, .close-modal-btn');

    if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
            modal.classList.add('show');
        });
    }

    closeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            modal.classList.remove('show');
        });
    });

    window.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.classList.remove('show');
        }
    });

    // 5. Form Submissions
    const userForm = document.getElementById('create-user-form');
    const roleSelect = document.getElementById('role');
    const deptGroup = document.getElementById('department-group');
    const deptInput = document.getElementById('department-input');
    const instIdGroup = document.getElementById('institutional-id-group');
    const instIdInput = document.getElementById('institutional-id');

    const facultyGroup = document.getElementById('faculty-group');
    const facultyInput = document.getElementById('faculty-input');

    if (roleSelect && deptGroup && deptInput && facultyGroup && facultyInput) {
        roleSelect.addEventListener('change', (e) => {
            const role = e.target.value;
            const needsDept = role === 'student' || role === 'instructor';

            facultyGroup.style.display = needsDept ? 'block' : 'none';
            deptGroup.style.display = needsDept ? 'block' : 'none';

            facultyInput.required = needsDept;
            deptInput.required = needsDept;

            if (!needsDept) {
                facultyInput.value = '';
                deptInput.value = '';
                deptInput.innerHTML = '<option value="" disabled selected hidden>Select Department...</option>';
            }

            if (instIdGroup && instIdInput) {
                instIdGroup.style.display = role === 'student' ? 'block' : 'none';
                instIdInput.required = role === 'student';
            }
        });

        // Link Faculty and Department
        facultyInput.addEventListener('change', () => {
            const facultyId = facultyInput.value;
            deptInput.innerHTML = '<option value="" disabled selected hidden>Select Department...</option>';

            if (allDepartments && allDepartments.length > 0) {
                const filteredDepts = allDepartments.filter(d => d.faculty_id === facultyId);
                filteredDepts.forEach(d => {
                    const opt = document.createElement('option');
                    opt.value = d.id;
                    opt.textContent = d.name;
                    deptInput.appendChild(opt);
                });
            }
        });
    }

    const editFacultyForm = document.getElementById('edit-faculty-form');
    if (editFacultyForm) {
        editFacultyForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = document.getElementById('edit-faculty-id').value;
            const nameInput = document.getElementById('edit-faculty-name-input').value.trim();
            const instId = document.getElementById('edit-faculty-institution-input').value;

            try {
                const response = await authFetch(`${API_BASE_URL}/departments/faculties/${id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ name: nameInput, institution_id: instId })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Faculty updated successfully!');
                    document.getElementById('edit-faculty-modal').style.display = 'none';
                    fetchFaculties();
                } else {
                    alert('Failed to update faculty: ' + result.message);
                }
            } catch (error) {
                console.error('Error updating faculty:', error);
                alert('An error occurred.');
            }
        });
    }

    window.openEditFacultyModal = (id) => {
        const faculty = allFaculties.find(f => f.id === id);
        if (faculty) {
            document.getElementById('edit-faculty-id').value = faculty.id;
            document.getElementById('edit-faculty-name-input').value = faculty.name;
            document.getElementById('edit-faculty-institution-input').value = faculty.institution_id || '';
            const titleEl = document.getElementById('edit-faculty-title');
            if (titleEl) titleEl.textContent = `Edit ${faculty.name}`;
            document.getElementById('edit-faculty-modal').style.display = 'flex';
        }
    };

    const addInstForm = document.getElementById('add-institution-form');
    if (addInstForm) {
        addInstForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nameInput = document.getElementById('inst-name').value.trim();

            try {
                const response = await authFetch(`${API_BASE_URL}/departments/institutions`, {
                    method: 'POST',
                    body: JSON.stringify({ name: nameInput })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Institution added successfully!');
                    document.getElementById('add-institution-modal').style.display = 'none';
                    addInstForm.reset();
                    fetchInstitutions();
                } else {
                    alert('Failed to add institution: ' + result.message);
                }
            } catch (error) {
                console.error('Error adding institution:', error);
                alert('An error occurred.');
            }
        });
    }

    const addFacultyForm = document.getElementById('add-faculty-form');
    if (addFacultyForm) {
        addFacultyForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nameInput = document.getElementById('faculty-name-input').value.trim();
            const instId = document.getElementById('faculty-institution-input').value;

            try {
                const response = await authFetch(`${API_BASE_URL}/departments/faculties`, {
                    method: 'POST',
                    body: JSON.stringify({ name: nameInput, institution_id: instId })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Faculty added successfully!');
                    document.getElementById('add-faculty-modal').style.display = 'none';
                    addFacultyForm.reset();
                    fetchFaculties();
                } else {
                    alert('Failed to add faculty: ' + result.message);
                }
            } catch (error) {
                console.error('Error adding faculty:', error);
                alert('An error occurred.');
            }
        });
    }

    const editInstForm = document.getElementById('edit-institution-form');
    if (editInstForm) {
        editInstForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = document.getElementById('edit-inst-id').value;
            const nameInput = document.getElementById('edit-inst-name').value.trim();

            try {
                const response = await authFetch(`${API_BASE_URL}/departments/institutions/${id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ name: nameInput })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Institution updated successfully!');
                    document.getElementById('edit-institution-modal').style.display = 'none';
                    fetchInstitutions();
                } else {
                    alert('Failed to update institution: ' + result.message);
                }
            } catch (error) {
                console.error('Error updating institution:', error);
                alert('An error occurred.');
            }
        });
    }

    window.openEditInstitutionModal = (id) => {
        const inst = allInstitutions.find(i => i.id === id);
        if (inst) {
            document.getElementById('edit-inst-id').value = inst.id;
            document.getElementById('edit-inst-name').value = inst.name;
            const titleEl = document.getElementById('edit-inst-title');
            if (titleEl) titleEl.textContent = `Edit ${inst.name}`;
            document.getElementById('edit-institution-modal').style.display = 'flex';
        }
    };

    const editDeptForm = document.getElementById('edit-dept-form');
    if (editDeptForm) {
        editDeptForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = document.getElementById('edit-dept-id').value;
            const name = document.getElementById('edit-dept-name').value.trim();
            const facultyId = document.getElementById('edit-dept-faculty').value;

            try {
                const response = await authFetch(`${API_BASE_URL}/departments/${id}`, {
                    method: 'PUT',
                    body: JSON.stringify({ name, faculty_id: facultyId })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Department updated successfully!');
                    document.getElementById('edit-department-modal').style.display = 'none';
                    fetchDepartments();
                } else {
                    alert('Failed to update department: ' + result.message);
                }
            } catch (error) {
                console.error('Error updating department:', error);
                alert('An error occurred.');
            }
        });
    }

    window.openEditDepartmentModal = (id) => {
        const dept = allDepartments.find(d => d.id === id);
        if (dept) {
            document.getElementById('edit-dept-id').value = dept.id;
            document.getElementById('edit-dept-name').value = dept.name;
            document.getElementById('edit-dept-faculty').value = dept.faculty_id || '';
            const titleEl = document.getElementById('edit-dept-title');
            if (titleEl) titleEl.textContent = `Edit ${dept.name}`;
            document.getElementById('edit-department-modal').style.display = 'flex';
        }
    };

    const addDeptForm = document.getElementById('add-dept-form');
    if (addDeptForm) {
        addDeptForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nameInput = document.getElementById('dept-name').value.trim();
            const facultyId = document.getElementById('dept-faculty').value;

            try {
                const response = await fetch('http://localhost:5000/api/departments', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: nameInput, faculty_id: facultyId })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Department added successfully!');
                    document.getElementById('add-department-modal').style.display = 'none';
                    addDeptForm.reset();
                    fetchDepartments(); // Refresh grid
                } else {
                    alert(`Failed to add department: ${result.message}`);
                }
            } catch (error) {
                alert(`Error adding department: ${error.message}`);
            }
        });
    }

    if (userForm) {
        userForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = document.getElementById('title') ? document.getElementById('title').value : 'None';
            const firstName = document.getElementById('first-name').value;
            const middleName = document.getElementById('middle-name').value;
            const lastName = document.getElementById('last-name').value;
            const email = document.getElementById('email').value;
            const role = document.getElementById('role').value;
            const deptId = document.getElementById('department-input').value || null;
            const instId = document.getElementById('institutional-id') ? document.getElementById('institutional-id').value : null;
            const passwordInput = document.getElementById('password').value.trim();
            const password = passwordInput !== '' ? passwordInput : '123456';
            const recoveryEmail = document.getElementById('recovery-email') ? document.getElementById('recovery-email').value : null;
            const phoneNumber = document.getElementById('phone-number') ? document.getElementById('phone-number').value : null;

            const payload = {
                title: title,
                first_name: firstName,
                middle_name: middleName,
                last_name: lastName,
                email: email,
                recovery_email: recoveryEmail,
                phone_number: phoneNumber,
                role: role,
                department_id: deptId,
                institutional_id: instId,
                password: password
            };

            try {
                const response = await authFetch(`${API_BASE_URL}/users`, {
                    method: 'POST',
                    body: JSON.stringify(payload)
                });
                const result = await response.json();

                if (result.success) {
                    alert(`User account for ${firstName} created successfully!`);
                    modal.classList.remove('show');
                    userForm.reset();
                    fetchUsers();
                } else {
                    alert(`Failed to create account: ${result.message}`);
                }
            } catch (error) {
                alert(`Error creating user account: ${error.message}`);
            }
        });
    }

    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    if (deleteSelectedBtn) {
        deleteSelectedBtn.addEventListener('click', async () => {
            const selectedCheckboxes = document.querySelectorAll('.row-checkbox:checked');
            const selectedIds = Array.from(selectedCheckboxes).map(cb => cb.value);
            if (selectedIds.length === 0) return;

            const password = prompt("Enter Permission Password to delete users:");
            const requiredPass = systemConfig.delete_user_password || '123321';

            if (password !== requiredPass) {
                alert("Incorrect permission password. Deletion canceled.");
                return;
            }

            try {
                for (const id of selectedIds) {
                    await authFetch(`${API_BASE_URL}/users/${id}`, { method: 'DELETE' });
                }
                alert("Selected users deleted successfully.");

                // Clear selection
                const bulkActionBar = document.getElementById('bulk-action-bar');
                if (bulkActionBar) bulkActionBar.style.display = 'none';

                fetchUsers();
            } catch (error) {
                alert("An error occurred while deleting users.");
            }
        });
    }

    const suspendSelectedBtn = document.getElementById('suspend-selected-btn');
    if (suspendSelectedBtn) {
        suspendSelectedBtn.addEventListener('click', async () => {
            const selectedCheckboxes = document.querySelectorAll('.row-checkbox:checked');
            const selectedIds = Array.from(selectedCheckboxes).map(cb => cb.value);
            if (selectedIds.length === 0) return;

            try {
                for (const id of selectedIds) {
                    await authFetch(`${API_BASE_URL}/users/${id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ is_active: false })
                    });
                }
                alert("Selected users suspended successfully.");

                // Clear selection
                const bulkActionBar = document.getElementById('bulk-action-bar');
                if (bulkActionBar) bulkActionBar.style.display = 'none';

                fetchUsers();
            } catch (error) {
                alert("An error occurred while suspending users.");
            }
        });
    }

    // --- 4. Course Catalog Management Logic ---
    let coursesData = [];
    const coursesTableBody = document.getElementById('courses-table-body');
    const courseSearch = document.getElementById('course-search');
    const createCourseForm = document.getElementById('create-course-form');
    const createCourseModal = document.getElementById('create-course-modal');

    // Filter selectors
    const courseInstFilter = document.getElementById('course-institution-filter');
    const courseFacultyFilter = document.getElementById('course-faculty-filter');
    const courseDeptFilter = document.getElementById('course-dept-filter');
    const courseYearFilter = document.getElementById('course-year-filter');
    const courseSemFilter = document.getElementById('course-semester-filter');
    const resetCoursesBtn = document.getElementById('reset-course-filters');

    async function initCoursesSection() {
        await Promise.all([
            fetchCourses(),
            populateCourseFilterDropdowns(),
            populateCreateCourseDropdowns()
        ]);
    }

    async function fetchCourses() {
        if (!coursesTableBody) return;
        try {
            const params = new URLSearchParams();
            if (courseInstFilter && courseInstFilter.value !== 'all') params.append('institution_id', courseInstFilter.value);
            if (courseFacultyFilter && courseFacultyFilter.value !== 'all') params.append('faculty_id', courseFacultyFilter.value);
            if (courseDeptFilter && courseDeptFilter.value !== 'all') params.append('department_id', courseDeptFilter.value);
            if (courseYearFilter && courseYearFilter.value !== 'all') params.append('year', courseYearFilter.value);
            if (courseSemFilter && courseSemFilter.value !== 'all') params.append('semester', courseSemFilter.value);
            const sortFilter = document.getElementById('course-sort-filter');
            if (sortFilter) params.append('sort', sortFilter.value);
            if (courseSearch && courseSearch.value) params.append('search', courseSearch.value);

            const response = await authFetch(`${API_BASE_URL}/courses?${params.toString()}`);
            const result = await response.json();
            if (result.success) {
                coursesData = result.data;
                renderCourses();
            }
        } catch (error) {
            console.error('Error fetching courses:', error);
        }
    }

    function renderCourses() {
        if (!coursesTableBody) return;
        coursesTableBody.innerHTML = (coursesData || []).map(course => `
            <tr>
                <td><strong style="color: var(--primary);">${course.course_code}</strong></td>
                <td><span style="font-weight: 600;">${course.title}</span></td>
                <td class="text-muted"><span class="badge" style="background: rgba(48, 86, 211, 0.05); color: var(--primary);">${course.department_name}</span></td>
                <td>
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <img src="https://ui-avatars.com/api/?name=${encodeURIComponent(course.instructor_name || 'N A')}&background=f1f5f9&color=64748b&rounded=true&size=24" class="avatar-sm" style="width:24px; height:24px;">
                        <span style="font-size: 0.9rem;">${course.instructor_name || 'Not Assigned'}</span>
                    </div>
                </td>
                <td><span class="text-muted">Yr ${course.year || 'N/A'}, Sem ${course.semester || 'N/A'}</span></td>
                <td style="text-align: center;">
                    <button class="icon-btn edit" title="Edit Course"><span class="material-symbols-outlined" style="font-size: 1.2rem;">edit_note</span></button>
                </td>
            </tr>
        `).join('');
    }

    // --- Course Detail Editing (Guide & Chapters) ---
    const editCourseModal = document.getElementById('edit-course-modal');
    const editCourseTitle = document.getElementById('edit-course-title');
    const editCourseCode = document.getElementById('edit-course-code');
    const closeEditCourseModal = document.querySelector('.close-edit-course-modal');
    const uploadGuideForm = document.getElementById('upload-guide-form');
    const addChapterForm = document.getElementById('add-chapter-form');
    const chaptersList = document.getElementById('chapters-list');
    let activeCourseId = null;

    // Helper to convert number to words for chapters
    function numberToWord(n) {
        const words = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
            'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
        return words[n] || n.toString();
    }

    async function openEditCourseModal(course) {
        activeCourseId = course.id;
        editCourseTitle.textContent = `Edit Details: ${course.title}`;
        editCourseCode.textContent = `Course Code: ${course.course_code}`;

        // Update Guide Status
        const statusEl = document.getElementById('current-guide-status');
        if (course.course_guide_url) {
            statusEl.innerHTML = `<span style="color: #10b981; display: flex; align-items: center; gap: 5px;"><span class="material-symbols-outlined">check_circle</span> Guide Uploaded</span>
                                  <a href="${API_BASE_URL.replace('/api', '')}${course.course_guide_url}" target="_blank" style="font-size: 0.8rem; margin-top: 5px; display: block; color: var(--primary);">View Current PDF</a>`;
        } else {
            statusEl.textContent = 'No guide uploaded yet.';
        }

        const chooseBtnText = document.getElementById('choose-btn-text');
        const saveBtn = document.getElementById('save-course-details-btn');
        if (chooseBtnText) chooseBtnText.textContent = 'Select Course Guide (PDF)';
        if (saveBtn) saveBtn.disabled = true;

        fetchChapters();
        editCourseModal.classList.add('show');
    }

    async function fetchChapters() {
        if (!activeCourseId) return;
        try {
            const res = await authFetch(`${API_BASE_URL}/courses/${activeCourseId}/chapters`);
            const result = await res.json();
            if (result.success) {
                chaptersList.innerHTML = result.data.length ? result.data.map(ch => `
                    <div style="padding: 10px 15px; background: white; border: 1px solid var(--border); border-radius: 8px; display: flex; justify-content: space-between; align-items: center;">
                        <span style="font-weight: 600; font-size: 0.85rem; color: var(--text-dark);">${ch.title}</span>
                        <span class="text-muted" style="font-size: 0.7rem; background: #f1f5f9; padding: 2px 8px; border-radius: 4px;">Chapter ${ch.order_index + 1}</span>
                    </div>
                `).join('') : '<p class="text-muted" style="text-align: center; padding: 20px; font-size: 0.85rem;">No chapters added yet.</p>';

                const label = document.getElementById('chapter-number-label');
                if (label) {
                    label.textContent = `Chapter ${numberToWord(result.data.length + 1)}:`;
                }
                updateSaveBtnState();
            }
        } catch (e) { console.error(e); }
    }

    function updateSaveBtnState() {
        const saveBtn = document.getElementById('save-course-details-btn');
        const fileInput = document.getElementById('guide-file-input');
        const hasFile = fileInput && fileInput.files.length > 0;
        const hasChapters = chaptersList && chaptersList.children.length > 0 && !chaptersList.querySelector('p.text-muted');

        if (saveBtn) saveBtn.disabled = !(hasFile || hasChapters);
    }

    if (closeEditCourseModal) closeEditCourseModal.addEventListener('click', () => editCourseModal.classList.remove('show'));

    const chooseGuideBtn = document.getElementById('choose-guide-btn');
    const guideFileInput = document.getElementById('guide-file-input');
    const saveCourseDetailsBtn = document.getElementById('save-course-details-btn');

    if (chooseGuideBtn) chooseGuideBtn.addEventListener('click', () => guideFileInput.click());
    if (guideFileInput) {
        guideFileInput.addEventListener('change', () => {
            const btnText = document.getElementById('choose-btn-text');
            if (guideFileInput.files.length > 0) {
                const fileName = guideFileInput.files[0].name;
                if (btnText) btnText.textContent = fileName.length > 20 ? fileName.substring(0, 17) + '...' : fileName;
            } else {
                if (btnText) btnText.textContent = 'Select Course Guide (PDF)';
            }
            updateSaveBtnState();
        });
    }

    if (saveCourseDetailsBtn) {
        saveCourseDetailsBtn.addEventListener('click', async () => {
            const fileInput = document.getElementById('guide-file-input');
            const hasFile = fileInput && fileInput.files.length > 0;

            saveCourseDetailsBtn.disabled = true;
            saveCourseDetailsBtn.textContent = 'Saving...';

            try {
                if (hasFile) {
                    const formData = new FormData();
                    formData.append('guide', fileInput.files[0]);

                    const res = await fetch(`${API_BASE_URL}/courses/${activeCourseId}/guide`, {
                        method: 'PUT',
                        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` },
                        body: formData
                    });
                    const result = await res.json();
                    if (!result.success) {
                        alert('Guide upload failed: ' + result.message);
                        saveCourseDetailsBtn.disabled = false;
                        saveCourseDetailsBtn.textContent = 'Save Changes';
                        return;
                    }
                }

                alert('Changes saved successfully!');
                fetchCourses();
                editCourseModal.classList.remove('show');
            } catch (err) {
                console.error(err);
                alert('Operation failed');
            } finally {
                saveCourseDetailsBtn.textContent = 'Save Changes';
                updateSaveBtnState();
            }
        });
    }

    // Robust event delegation for chapter addition
    document.addEventListener('submit', async (e) => {
        if (e.target && e.target.id === 'add-chapter-form') {
            e.preventDefault();
            const form = e.target;
            const titleInput = form.querySelector('#chapter-title-input');
            const title = titleInput ? titleInput.value.trim() : '';
            if (!title) return;

            if (!activeCourseId) {
                alert("Session lost. Please close and reopen the modal.");
                return;
            }

            // Count existing chapters accurately
            const existingCount = chaptersList.querySelectorAll(':scope > div').length;

            try {
                const res = await authFetch(`${API_BASE_URL}/courses/${activeCourseId}/chapters`, {
                    method: 'POST',
                    body: JSON.stringify({ title, order_index: existingCount })
                });
                const result = await res.json();
                if (result.success) {
                    titleInput.value = '';
                    titleInput.focus();
                    fetchChapters();
                } else {
                    alert('Error: ' + result.message);
                }
            } catch (err) {
                console.error(err);
                alert('Connection failed while adding chapter');
            }
        }
    });

    if (coursesTableBody) {
        coursesTableBody.addEventListener('click', (e) => {
            const editBtn = e.target.closest('.edit');
            if (editBtn) {
                const tr = editBtn.closest('tr');
                const trs = Array.from(coursesTableBody.querySelectorAll('tr'));
                const index = trs.indexOf(tr);
                if (coursesData[index]) openEditCourseModal(coursesData[index]);
            }
        });
    }

    async function populateCourseFilterDropdowns() {
        try {
            const instRes = await authFetch(`${API_BASE_URL}/departments/institutions`);
            const instData = await instRes.json();
            if (instData.success && courseInstFilter) {
                courseInstFilter.innerHTML = '<option value="all">All Institutions</option>' +
                    instData.data.map(i => `<option value="${i.id}">${i.name}</option>`).join('');
            }
            const facRes = await authFetch(`${API_BASE_URL}/departments/faculties`);
            const facData = await facRes.json();
            if (facData.success && courseFacultyFilter) {
                courseFacultyFilter.innerHTML = '<option value="all">All Faculties</option>' +
                    facData.data.map(f => `<option value="${f.id}">${f.name}</option>`).join('');
            }
            const deptRes = await authFetch(`${API_BASE_URL}/departments`);
            const deptData = await deptRes.json();
            if (deptData.success && courseDeptFilter) {
                courseDeptFilter.innerHTML = '<option value="all">All Departments</option>' +
                    deptData.data.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
            }
        } catch (e) { console.error(e); }
    }



    async function populateCreateCourseDropdowns() {
        try {
            const deptSelect = document.getElementById('course-dept-input');
            const instructorSelect = document.getElementById('course-instructor-input');

            // Departments
            const deptRes = await authFetch(`${API_BASE_URL}/departments`);
            const deptData = await deptRes.json();
            if (deptData.success && deptSelect) {
                deptSelect.innerHTML = '<option value="" disabled selected hidden>Select Department...</option>' +
                    deptData.data.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
                setupSearchableSelect('dept-search-container');
            }

            // Instructors
            const userRes = await authFetch(`${API_BASE_URL}/users`);
            const userData = await userRes.json();
            if (userData.success && instructorSelect) {
                const instructors = userData.data.filter(u => u.role === 'instructor');
                instructorSelect.innerHTML = '<option value="" disabled selected hidden>Select Instructor...</option>';
                instructors.forEach(i => {
                    const instructorName = `${i.first_name} ${i.middle_name || ""}`.trim();
                    instructorSelect.innerHTML += `<option value="${i.id}">${instructorName}</option>`;
                });
                setupSearchableSelect('instructor-search-container');
            }
        } catch (e) { console.error(e); }
    }

    function setupSearchableSelect(containerId, isMultiple = false, clearOnSelect = false) {
        const container = document.getElementById(containerId);
        if (!container) return;

        const input = container.querySelector('.searchable-select-input');
        const dropdown = container.querySelector('.searchable-select-dropdown');
        const select = container.querySelector('select');

        // Prevent duplicate listener attachments
        if (container.dataset.initialized) {
            // Just update the dropdown content if already focused
            if (document.activeElement === input) {
                const options = Array.from(select.options).filter(opt => !opt.disabled);
                const filter = input.value.toLowerCase();
                const filtered = options.filter(opt => opt.text.toLowerCase().includes(filter));
                dropdown.innerHTML = filtered.length ? filtered.map(opt => `
                    <div class="searchable-select-option ${isMultiple && opt.selected ? 'selected' : ''}" data-value="${opt.value}">
                        ${isMultiple ? `<input type="checkbox" ${opt.selected ? 'checked' : ''} style="margin-right: 8px;">` : ''}
                        ${opt.text}
                    </div>
                `).join('') : '<div class="searchable-select-no-results">No matches found</div>';
            }
            return;
        }
        container.dataset.initialized = 'true';

        const renderDropdown = (filter = '') => {
            const options = Array.from(select.options).filter(opt => !opt.disabled);
            const filtered = options.filter(opt => opt.text.toLowerCase().includes(filter.toLowerCase()));
            dropdown.innerHTML = filtered.length ? filtered.map(opt => `
                <div class="searchable-select-option ${isMultiple && opt.selected ? 'selected' : ''}" data-value="${opt.value}">
                    ${isMultiple ? `<input type="checkbox" ${opt.selected ? 'checked' : ''} style="margin-right: 8px;">` : ''}
                    ${opt.text}
                </div>
            `).join('') : '<div class="searchable-select-no-results">No matches found</div>';

            dropdown.classList.add('show');
        };

        const updateSelectedDisplay = () => {
            if (isMultiple) {
                const selectedTexts = Array.from(select.options).filter(opt => opt.selected).map(opt => opt.text);
                input.value = selectedTexts.length > 0 ? selectedTexts.join(', ') : '';
                input.placeholder = selectedTexts.length > 0 ? '' : 'Select Options...';
            }
        };

        // Event Listeners
        input.addEventListener('focus', () => renderDropdown(input.value));
        input.addEventListener('input', () => renderDropdown(input.value));

        dropdown.addEventListener('click', (e) => {
            const optionEl = e.target.closest('.searchable-select-option');
            if (optionEl) {
                const val = optionEl.getAttribute('data-value');
                const option = Array.from(select.options).find(opt => opt.value === val);

                if (isMultiple) {
                    option.selected = !option.selected;
                    const checkbox = optionEl.querySelector('input[type="checkbox"]');
                    if (checkbox) checkbox.checked = option.selected;

                    if (option.selected) {
                        optionEl.classList.add('selected');
                    } else {
                        optionEl.classList.remove('selected');
                    }
                    updateSelectedDisplay();
                    input.focus();
                } else {
                    if (clearOnSelect) {
                        input.value = '';
                    } else {
                        input.value = option.text;
                    }
                    select.value = val;
                    dropdown.classList.remove('show');
                }
                select.dispatchEvent(new Event('change'));
            }
        });

        document.addEventListener('click', (e) => {
            if (!container.contains(e.target)) dropdown.classList.remove('show');
        });
    }

    // Modal & Filter Event Listeners
    const openCourseModalBtn = document.getElementById('open-create-course-modal');
    const closeCourseModalBtns = document.querySelectorAll('.close-course-modal, .close-course-modal-btn');

    if (openCourseModalBtn) {
        openCourseModalBtn.addEventListener('click', () => {
            createCourseModal.classList.add('show');
            populateCreateCourseDropdowns();
        });
    }

    closeCourseModalBtns.forEach(btn => {
        btn.addEventListener('click', () => createCourseModal.classList.remove('show'));
    });

    const courseSortFilter = document.getElementById('course-sort-filter');
    [courseInstFilter, courseFacultyFilter, courseDeptFilter, courseYearFilter, courseSemFilter, courseSortFilter].forEach(el => {
        if (el) el.addEventListener('change', fetchCourses);
    });
    if (courseSearch) courseSearch.addEventListener('input', fetchCourses);
    if (resetCoursesBtn) {
        resetCoursesBtn.addEventListener('click', () => {
            if (courseInstFilter) courseInstFilter.value = 'all';
            if (courseFacultyFilter) courseFacultyFilter.value = 'all';
            if (courseDeptFilter) courseDeptFilter.value = 'all';
            if (courseYearFilter) courseYearFilter.value = 'all';
            if (courseSemFilter) courseSemFilter.value = 'all';
            if (courseSortFilter) courseSortFilter.value = 'newest';
            if (courseSearch) courseSearch.value = '';
            fetchCourses();
        });
    }

    if (createCourseForm) {
        createCourseForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const payload = {
                course_code: document.getElementById('course-code-input').value.trim().toUpperCase(),
                title: document.getElementById('course-title-input').value.trim(),
                description: document.getElementById('course-desc-input').value.trim(),
                department_id: document.getElementById('course-dept-input').value,
                instructor_id: document.getElementById('course-instructor-input').value,
                year: parseInt(document.getElementById('course-year-input').value),
                semester: parseInt(document.getElementById('course-semester-input').value)
            };
            try {
                const res = await authFetch(`${API_BASE_URL}/courses`, { method: 'POST', body: JSON.stringify(payload) });
                const result = await res.json();
                if (result.success) {
                    alert('Course created successfully!');
                    createCourseModal.classList.remove('show');
                    createCourseForm.reset();
                    fetchCourses();
                } else { alert('Error: ' + result.message); }
            } catch (err) { alert('Connection error'); }
        });
    }

    // Navigation trigger for courses section
    const currentNavItems = document.querySelectorAll('.nav-item');
    currentNavItems.forEach(item => {
        item.addEventListener('click', () => {
            if (item.getAttribute('data-target') === 'courses') {
                initCoursesSection();
            }
        });
    });

    // Check if courses view is active on load
    if (document.querySelector('.nav-item.active[data-target="courses"]')) {
        initCoursesSection();
    }

    // --- 3. Support Inbox Mockup ---
    let tickets = [];

    const supportTableBody = document.getElementById('support-table-body');
    let currentlyViewedTicketId = null;
    async function fetchTickets() {
        try {
            // Note: If you add support tickets to backend, change this to authFetch
            // For now, let's keep it as is or try to fetch from /api/system/tickets if you implement it
            const response = await authFetch(`${API_BASE_URL}/system/tickets`).catch(() => null);
            if (response && response.status === 200) {
                const result = await response.json();
                tickets = result.data;
            } else {
                // Fallback mockup
                tickets = [
                    { id: '#1045', user_email: 'a.smith@university.edu', subject: 'Forgot Password', status: 'Open', created_at: new Date() },
                    { id: '#1044', user_email: 'faculty.john@university.edu', subject: 'Cannot upload PDF', status: 'Open', created_at: new Date() }
                ];
            }
            renderSupportTickets();
        } catch (error) {
            renderSupportTickets(); // render default
        }
    }

    const renderSupportTickets = () => {
        if (!supportTableBody) return;
        supportTableBody.innerHTML = '';
        tickets.forEach(ticket => {
            const tr = document.createElement('tr');
            tr.style.cursor = 'pointer';
            tr.innerHTML = `
                <td><strong>${ticket.id.substring(0, 5)}</strong></td>
                <td>${ticket.user_email || 'anonymous'}</td>
                <td>${ticket.subject}</td>
                <td><span class="badge" style="background: #fef3c7; color: #d97706;">${ticket.status}</span></td>
                <td>${timeAgo(new Date(ticket.created_at || new Date()))}</td>
                <td><button class="btn btn-secondary btn-sm">View Details</button></td>
            `;
            tr.addEventListener('click', () => openTicketDetail(ticket.id));
            supportTableBody.appendChild(tr);
        });
    }

    // Modal elements for Ticket Detail
    const ticketDetailModal = document.getElementById('ticket-detail-modal');
    const closeTicketModalBtns = document.querySelectorAll('#close-ticket-modal, .close-ticket-modal-btn');

    const openTicketDetail = (id) => {
        currentlyViewedTicketId = id;
        const ticket = tickets.find(t => t.id === id);
        if (!ticket || !ticketDetailModal) return;

        document.getElementById('detail-ticket-id').textContent = ticket.id;
        document.getElementById('detail-ticket-status').textContent = ticket.status;
        document.getElementById('detail-ticket-email').textContent = ticket.user_email || 'anonymous';
        document.getElementById('detail-ticket-subject').textContent = ticket.subject;
        document.getElementById('detail-ticket-desc').textContent = ticket.description || 'No detailed description provided.';
        document.getElementById('detail-ticket-date').textContent = new Date(ticket.created_at).toLocaleString();

        // Show/Hide Profile Update specific actions
        const profileActions = document.getElementById('profile-update-actions');
        if (profileActions) {
            if (ticket.subject === 'Profile Update Request') {
                profileActions.style.display = 'flex';
            } else {
                profileActions.style.display = 'none';
            }
        }

        ticketDetailModal.classList.add('show');
    };

    // Profile Update Button Listeners
    const acceptProfileBtn = document.getElementById('accept-profile-btn');
    const rejectProfileBtn = document.getElementById('reject-profile-btn');

    if (acceptProfileBtn) {
        acceptProfileBtn.onclick = async () => {
            const ticket = tickets.find(t => t.id === currentlyViewedTicketId);
            if (!ticket) return;

            try {
                // Send Notification
                await authFetch(`${API_BASE_URL}/system-messages/send`, {
                    method: 'POST',
                    body: JSON.stringify({
                        title: 'Profile Update Accepted',
                        content: 'Your request to update your personal information has been reviewed and accepted by the administrator.',
                        recipient_type: 'individual',
                        recipients: [ticket.user_id]
                    })
                });

                alert('Profile changes accepted and user has been notified!');
                ticketDetailModal.classList.remove('show');
            } catch (error) {
                console.error('Error notifying user:', error);
                alert('Changes accepted but failed to notify user.');
            }
        };
    }

    if (rejectProfileBtn) {
        rejectProfileBtn.onclick = async () => {
            const ticket = tickets.find(t => t.id === currentlyViewedTicketId);
            if (!ticket) return;

            if (confirm('Are you sure you want to reject these profile changes? The user will be notified.')) {
                try {
                    // Send Notification
                    await authFetch(`${API_BASE_URL}/system-messages/send`, {
                        method: 'POST',
                        body: JSON.stringify({
                            title: 'Profile Update Rejected',
                            content: 'Your request to update your personal information was rejected. Please contact the administrator for more details.',
                            recipient_type: 'individual',
                            recipients: [ticket.user_id]
                        })
                    });

                    alert('Profile update request rejected and user has been notified.');
                    ticketDetailModal.classList.remove('show');
                } catch (error) {
                    console.error('Error notifying user:', error);
                    alert('Request rejected but failed to notify user.');
                }
            }
        };
    }

    closeTicketModalBtns.forEach(btn => {
        btn.addEventListener('click', () => ticketDetailModal.classList.remove('show'));
    });

    const resolveTicketBtn = document.getElementById('resolve-ticket-btn');
    if (resolveTicketBtn) {
        resolveTicketBtn.addEventListener('click', () => {
            alert('Ticket marked as resolved (Simulation)');
            ticketDetailModal.classList.remove('show');
        });
    }

    // Add fetchTickets to initDashboard
    const currentInit = initDashboard;
    initDashboard = function () {
        currentInit();
        fetchTickets();
    };

    // 6. Action Buttons

    const triggerManualBackupBtn = document.getElementById('trigger-manual-backup');
    const backupStatusMsg = document.getElementById('backup-status-msg');
    if (triggerManualBackupBtn && backupStatusMsg) {
        triggerManualBackupBtn.addEventListener('click', async () => {
            const originalContent = triggerManualBackupBtn.innerHTML;
            triggerManualBackupBtn.innerHTML = '<span class="material-symbols-outlined" style="animation: spin 1s linear infinite;">sync</span><span class="backup-text">Backing up database...</span>';
            triggerManualBackupBtn.disabled = true;
            backupStatusMsg.style.display = 'none';

            try {
                const response = await authFetch(`${API_BASE_URL}/system/backup`, { method: 'POST' });
                const result = await response.json();

                setTimeout(() => {
                    triggerManualBackupBtn.innerHTML = originalContent;
                    triggerManualBackupBtn.disabled = false;

                    if (result.success) {
                        backupStatusMsg.textContent = result.message;
                        backupStatusMsg.style.color = '#10b981'; // Success color
                    } else {
                        backupStatusMsg.textContent = 'Error: ' + result.message;
                        backupStatusMsg.style.color = '#ef4444';
                    }
                    backupStatusMsg.style.display = 'block';
                }, 1500);
            } catch (error) {
                triggerManualBackupBtn.innerHTML = originalContent;
                triggerManualBackupBtn.disabled = false;
                backupStatusMsg.textContent = 'Network error during backup';
                backupStatusMsg.style.color = '#ef4444';
                backupStatusMsg.style.display = 'block';
            }
        });
    }

    // Duplicate logoutBtn removed (handled in Section 0)

    // 7. Chart Data Configurations
    const engagementCtx = document.getElementById('engagement-chart');
    const statusPieCtx = document.getElementById('statusPieChart');

    // Gradient definitions
    let engagementGradient = null;
    let hoverGradient = null;

    if (engagementCtx) {
        const ctx = engagementCtx.getContext('2d');
        engagementGradient = ctx.createLinearGradient(0, 0, 0, 300);
        engagementGradient.addColorStop(0, '#3056D3');
        engagementGradient.addColorStop(1, '#818CF8');

        hoverGradient = '#2DD4BF';
    }

    const chartDataMap = {
        day: {
            labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
            data: [40, 60, 35, 80, 50, 90, 70]
        },
        week: {
            labels: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'],
            data: [20, 85, 45, 60, 90, 30, 80]
        },
        month: {
            labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'],
            data: [70, 50, 80, 40, 65, 55, 95]
        }
    };

    let engagementChartInstance = null;

    if (engagementCtx) {
        engagementChartInstance = new Chart(engagementCtx, {
            type: 'bar',
            data: {
                labels: chartDataMap.day.labels,
                datasets: [{
                    label: 'Login Engagements',
                    data: chartDataMap.day.data,
                    backgroundColor: engagementGradient,
                    hoverBackgroundColor: hoverGradient,
                    borderRadius: 6,
                    borderSkipped: false,
                    barPercentage: 0.6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(15, 23, 42, 0.85)',
                        titleFont: { family: 'Inter', size: 13 },
                        bodyFont: { family: 'Inter', size: 12 },
                        padding: 10,
                        cornerRadius: 6,
                        yAlign: 'bottom'
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        grid: { color: '#E2E8F0', drawBorder: false },
                        border: { display: false },
                        ticks: { color: '#64748B', font: { family: 'Inter' } }
                    },
                    x: {
                        grid: { display: false, drawBorder: false },
                        border: { display: false },
                        ticks: { color: '#64748B', font: { family: 'Inter' } }
                    }
                }
            }
        });
    }

    let statusPieChartInstance = null;
    if (statusPieCtx) {
        statusPieChartInstance = new Chart(statusPieCtx, {
            type: 'doughnut',
            data: {
                labels: ['Online', 'Active', 'Pending', 'Suspended'],
                datasets: [{
                    data: [0, 0, 0, 0],
                    backgroundColor: [
                        '#10B981', // green  – online
                        '#3B82F6', // blue   – active
                        '#F59E0B', // amber  – pending
                        '#EF4444'  // red    – suspended
                    ],
                    borderWidth: 2,
                    borderColor: '#FFFFFF',
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: 'rgba(15, 23, 42, 0.85)',
                        titleFont: { family: 'Inter', size: 13 },
                        bodyFont: { family: 'Inter', size: 12 },
                        padding: 10,
                        cornerRadius: 6
                    }
                }
            }
        });
    }

    function updateStatusPieChart(users) {
        if (!statusPieChartInstance) return;

        let onlineCount = 0, activeCount = 0, pendingCount = 0, suspendedCount = 0;

        users.forEach(u => {
            if (u.status === 'Online') onlineCount++;
            else if (u.status === 'Active') activeCount++;
            else if (u.status === 'Pending') pendingCount++;
            else suspendedCount++;
        });

        statusPieChartInstance.data.datasets[0].data = [onlineCount, activeCount, pendingCount, suspendedCount];
        statusPieChartInstance.update();

        const legendContainer = document.getElementById('status-donut-legend');
        if (legendContainer) {
            legendContainer.innerHTML = `
                <div style="display: flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--text-dark);">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #10B981;"></span>
                    Online (${onlineCount})
                </div>
                <div style="display: flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--text-dark);">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #3B82F6;"></span>
                    Active (${activeCount})
                </div>
                <div style="display: flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--text-dark);">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #F59E0B;"></span>
                    Pending (${pendingCount})
                </div>
                <div style="display: flex; align-items: center; gap: 6px; font-size: 0.85rem; color: var(--text-dark);">
                    <span style="width: 10px; height: 10px; border-radius: 50%; background: #EF4444;"></span>
                    Suspended (${suspendedCount})
                </div>
            `;
        }
    }

    // Chart Toggles
    const toggleBtns = document.querySelectorAll('.toggle-btn');
    if (toggleBtns.length > 0 && engagementChartInstance) {
        toggleBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                toggleBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');

                const range = btn.getAttribute('data-range');
                const selectedData = chartDataMap[range] || chartDataMap.day;

                engagementChartInstance.data.labels = selectedData.labels;
                engagementChartInstance.data.datasets[0].data = selectedData.data;
                engagementChartInstance.update();
            });
        });
    }

    function updateEngagementChartData(logs) {
        if (!engagementChartInstance) return;

        console.log('Updating engagement chart with real data...', logs.length);

        let loginLogs = logs.filter(l => l.action && l.action.toLowerCase().match(/log|sign|auth|session/));
        if (loginLogs.length === 0) {
            // If no specific login logs, use all logs as engagement data to avoid an empty chart
            loginLogs = logs;
        }

        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        const dayLabels = [];
        const dayCounts = Array(7).fill(0);
        for (let i = 6; i >= 0; i--) {
            const d = new Date(today);
            d.setDate(today.getDate() - i);
            dayLabels.push(d.toLocaleDateString('en-US', { weekday: 'short' }));
        }

        const weekCounts = Array(7).fill(0);
        const monthLabels = [];
        const monthCounts = Array(7).fill(0);

        for (let i = 6; i >= 0; i--) {
            const d = new Date(today);
            d.setMonth(today.getMonth() - i);
            monthLabels.push(d.toLocaleDateString('en-US', { month: 'short' }));
        }

        loginLogs.forEach(log => {
            const logDate = new Date(log.created_at);
            const logDay = new Date(logDate.getFullYear(), logDate.getMonth(), logDate.getDate());

            const dayDiff = Math.floor((today - logDay) / (1000 * 60 * 60 * 24));
            if (dayDiff >= 0 && dayDiff < 7) {
                dayCounts[6 - dayDiff]++;
            }

            const weekDiff = Math.floor(dayDiff / 7);
            if (weekDiff >= 0 && weekDiff < 7) {
                weekCounts[6 - weekDiff]++;
            }

            const monthDiff = (today.getFullYear() - logDay.getFullYear()) * 12 + today.getMonth() - logDay.getMonth();
            if (monthDiff >= 0 && monthDiff < 7) {
                monthCounts[6 - monthDiff]++;
            }
        });

        chartDataMap.day.labels = dayLabels;
        chartDataMap.day.data = dayCounts;

        chartDataMap.week.labels = ['6w ago', '5w ago', '4w ago', '3w ago', '2w ago', 'Last week', 'This week'];
        chartDataMap.week.data = weekCounts;

        chartDataMap.month.labels = monthLabels;
        chartDataMap.month.data = monthCounts;

        const activeToggle = document.querySelector('.chart-toggles .toggle-btn.active');
        const range = activeToggle ? activeToggle.getAttribute('data-range') : 'day';

        if (chartDataMap[range]) {
            engagementChartInstance.data.labels = chartDataMap[range].labels;
            engagementChartInstance.data.datasets[0].data = chartDataMap[range].data;
            engagementChartInstance.update();
        }
    }

    // 8. Bulk Action Checkbox Logic
    const bulkActionBar = document.getElementById('bulk-action-bar');
    const bulkActionCount = document.getElementById('bulk-action-count');
    const globalEditBtn = document.getElementById('global-edit-btn');

    function attachCheckboxListeners() {
        const rowCheckboxes = document.querySelectorAll('.row-checkbox');
        const allRowCheckbox = document.getElementById('all-row-checkbox');

        if (allRowCheckbox) {
            allRowCheckbox.checked = false; // Reset on new render
            allRowCheckbox.addEventListener('change', function () {
                rowCheckboxes.forEach(cb => {
                    cb.checked = this.checked;
                    const tr = cb.closest('tr');
                    if (this.checked) tr.classList.add('row-selected');
                    else tr.classList.remove('row-selected');
                });
                updateBulkBar();
            });
        }

        if (bulkActionBar && rowCheckboxes.length > 0) {
            rowCheckboxes.forEach(checkbox => {
                checkbox.addEventListener('change', function () {
                    const tr = this.closest('tr');
                    if (this.checked) {
                        tr.classList.add('row-selected');
                    } else {
                        tr.classList.remove('row-selected');
                        if (allRowCheckbox) allRowCheckbox.checked = false;
                    }
                    updateBulkBar();
                });
            });
        }
    }

    function updateBulkBar() {
        const checkedCount = document.querySelectorAll('.row-checkbox:checked').length;
        if (checkedCount > 0) {
            bulkActionBar.style.display = 'flex';
            bulkActionCount.textContent = `${checkedCount} User${checkedCount > 1 ? 's' : ''} Selected`;

            if (globalEditBtn) {
                if (checkedCount === 1) {
                    globalEditBtn.classList.add('active');
                    globalEditBtn.disabled = false;
                } else {
                    globalEditBtn.classList.remove('active');
                    globalEditBtn.disabled = true;
                }
            }
        } else {
            bulkActionBar.style.display = 'none';
            if (globalEditBtn) {
                globalEditBtn.classList.remove('active');
                globalEditBtn.disabled = true;
            }
        }
    }

    function attachFullProfileStatusToggle() {
        const toggle = document.getElementById('full-profile-status-toggle');
        if (!toggle || toggle.dataset.listenerAttached) return;
        toggle.dataset.listenerAttached = 'true';

        toggle.addEventListener('change', async function () {
            const id = this.getAttribute('data-id');
            const isActive = this.checked;
            try {
                await authFetch(`${API_BASE_URL}/users/${id}/status`, {
                    method: 'PATCH',
                    body: JSON.stringify({ is_active: isActive })
                });
                fetchUsers();

                const statusText = isActive ? 'Active' : 'Suspended';
                const statusClass = isActive ? 'status-active' : 'status-suspended';
                const badge = document.getElementById('full-profile-status-badge');
                if (badge) badge.outerHTML = `<span id="full-profile-status-badge" class="badge ${statusClass}">${statusText}</span>`;
            } catch (e) {
                console.error('Error toggling status:', e);
            }
        });
    }

    // 9. Profile Drawer Logic
    const profileDrawer = document.getElementById('profile-drawer');
    const closeDrawerBtn = document.getElementById('close-drawer-btn');

    const openDrawerWithRowData = (tr) => {
        if (!tr || !profileDrawer) return;
        const avatarSrc = tr.querySelector('.avatar-sm').src;
        const nameText = tr.cells[1].querySelector('.user-name').textContent;
        const email = tr.cells[2].textContent;
        const roleHtml = tr.cells[3].innerHTML;
        const dept = tr.cells[4].textContent;
        const userId = tr.querySelector('.row-checkbox').value;

        document.getElementById('drawer-avatar').src = avatarSrc;
        document.getElementById('drawer-name').textContent = nameText;
        document.getElementById('drawer-email').textContent = email;
        document.getElementById('drawer-role').outerHTML = `<span id="drawer-role">${roleHtml}</span>`;
        document.getElementById('drawer-dept').textContent = dept;
        // Store userId on drawer for use when opening full profile
        profileDrawer.setAttribute('data-user-id', userId);

        const fullUser = (typeof usersData !== 'undefined' && usersData) ? usersData.find(u => String(u.id) === String(userId)) : null;

        const drawerPhoneEl = document.getElementById('drawer-phone');
        if (drawerPhoneEl) drawerPhoneEl.textContent = fullUser && fullUser.phone_number ? fullUser.phone_number : '-';

        const drawerRecoveryEl = document.getElementById('drawer-recovery-email');
        if (drawerRecoveryEl) drawerRecoveryEl.textContent = fullUser && fullUser.recovery_email ? fullUser.recovery_email : '-';

        profileDrawer.classList.add('open');
    };

    function attachDrawerListeners() {
        const clickableNames = document.querySelectorAll('.clickable-name');
        if (profileDrawer && clickableNames.length > 0) {
            clickableNames.forEach(nameEl => {
                // remove existing listener avoiding duplicates
                const newNameEl = nameEl.cloneNode(true);
                nameEl.parentNode.replaceChild(newNameEl, nameEl);

                newNameEl.addEventListener('click', function () {
                    openDrawerWithRowData(this.closest('tr'));
                });
            });
        }
    }

    if (closeDrawerBtn) {
        closeDrawerBtn.addEventListener('click', () => {
            profileDrawer.classList.remove('open');
        });
    }

    if (globalEditBtn) {
        globalEditBtn.addEventListener('click', () => {
            const checkedCheckbox = document.querySelector('.row-checkbox:checked');
            if (checkedCheckbox) openDrawerWithRowData(checkedCheckbox.closest('tr'));
        });
    }

    // Edit User & View Full Profile from Drawer
    const drawerEditUserBtn = document.getElementById('drawer-edit-user-btn');
    const drawerViewProfileBtn = document.getElementById('drawer-view-profile-btn');
    const userProfileModal = document.getElementById('user-profile-modal');
    const closeProfileModalBtns = document.querySelectorAll('.close-profile-modal, .close-profile-btn');
    const updateProfileForm = document.getElementById('update-user-form');

    function openUserProfileModal(readOnly) {
        if (!userProfileModal) return;

        // Grab header data from drawer
        const avatarSrc = document.getElementById('drawer-avatar').src;
        const nameText = document.getElementById('drawer-name').textContent;
        const emailText = document.getElementById('drawer-email').textContent;
        const roleHtml = document.getElementById('drawer-role').innerHTML;

        // Populate modal profile header
        const profileAvatar = document.getElementById('profile-avatar');
        const profileName = document.getElementById('profile-display-name');
        const profileEmail = document.getElementById('profile-display-email');
        const profileRole = document.getElementById('profile-display-role');

        if (profileAvatar) profileAvatar.src = avatarSrc;
        if (profileName) profileName.textContent = nameText;
        if (profileEmail) profileEmail.textContent = emailText;
        if (profileRole) profileRole.innerHTML = roleHtml;

        // Get full user object from usersData
        const userId = profileDrawer ? profileDrawer.getAttribute('data-user-id') : null;
        const u = (typeof usersData !== 'undefined' && usersData) ? usersData.find(x => String(x.id) === String(userId)) : null;

        // Helper to safely set input value
        const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val || ''; };

        // Populate all form fields
        setVal('profile-first-name', u ? u.first_name : '');
        setVal('profile-middle-name', u ? (u.middle_name !== '-' ? u.middle_name : '') : '');
        setVal('profile-last-name', u ? u.last_name : '');
        setVal('profile-inst-id', u ? (u.institutional_id !== '-' ? u.institutional_id : '') : '');
        setVal('profile-phone', u ? u.phone_number : '');
        setVal('profile-recovery-email', u ? u.recovery_email : '');
        setVal('profile-gpa', u ? (u.gpa || '') : '');
        // profile-section is now a <select> populated async below

        // Year select
        const yearSel = document.getElementById('profile-year');
        if (yearSel && u && u.year && u.year !== '-') {
            Array.from(yearSel.options).forEach(opt => { opt.selected = opt.value === String(u.year); });
        }

        // ── Cascading Dropdowns: Faculty → Department → Section ─────────────
        const currentSection = u ? (u.section && u.section !== '-' ? u.section : '') : '';

        // 1. Populate Faculty dropdown from allFaculties (no placeholder — current value is default)
        const facultySel = document.getElementById('profile-faculty');
        if (facultySel) {
            facultySel.innerHTML = '';
            allFaculties.forEach(f => {
                const opt = new Option(f.name, f.name);
                if (u && u.faculty && u.faculty !== '-' && f.name === u.faculty) opt.selected = true;
                facultySel.add(opt);
            });
        }

        // 2. Populate Department dropdown, filtered by a given faculty name (no placeholder)
        const populateProfileDepts = (facultyName) => {
            const ds = document.getElementById('profile-department');
            if (!ds) return;
            const filtered = (facultyName && facultyName !== '')
                ? allDepartments.filter(d => d.faculty_name === facultyName)
                : allDepartments;
            ds.innerHTML = '';
            filtered.forEach(d => {
                const opt = new Option(d.name, d.id);
                if (u && u.dept && u.dept !== '-' && d.name === u.dept) opt.selected = true;
                ds.add(opt);
            });
        };

        // 3. Fetch and populate Section dropdown from API for a given department ID (no placeholder)
        const populateProfileSections = async (deptId) => {
            const ss = document.getElementById('profile-section');
            if (!ss) return;
            if (!deptId) {
                ss.innerHTML = '';
                if (currentSection) ss.add(new Option(currentSection, currentSection, true, true));
                return;
            }
            ss.innerHTML = '<option value="" disabled>Loading sections...</option>';
            ss.disabled = true;
            try {
                const res = await authFetch(`${API_BASE_URL}/departments/${deptId}/sections`);
                const result = await res.json();
                ss.innerHTML = '';
                if (result.success && Array.isArray(result.data) && result.data.length > 0) {
                    result.data.forEach(s => {
                        const val = typeof s === 'string' ? s : (s.name || s.section_name || String(s));
                        const opt = new Option(val, val);
                        if (currentSection && val.toUpperCase() === currentSection.toUpperCase()) opt.selected = true;
                        ss.add(opt);
                    });
                } else if (currentSection) {
                    // No DB sections — preserve whatever the user already had
                    ss.add(new Option(currentSection, currentSection, true, true));
                }
            } catch (err) {
                console.error('Error fetching sections for edit modal:', err);
                ss.innerHTML = '';
                if (currentSection) ss.add(new Option(currentSection, currentSection, true, true));
            } finally {
                ss.disabled = false;
            }
        };

        // Initial cascade: populate depts based on user's faculty, then sections based on dept
        populateProfileDepts(u ? u.faculty : '');
        const deptSel = document.getElementById('profile-department');
        populateProfileSections(deptSel ? deptSel.value : '');

        // Attach change listeners (clone elements first to clear any stale listeners)
        const oldFacultySel = document.getElementById('profile-faculty');
        if (oldFacultySel) {
            const freshFacultySel = oldFacultySel.cloneNode(true);
            oldFacultySel.parentNode.replaceChild(freshFacultySel, oldFacultySel);
            freshFacultySel.addEventListener('change', function () {
                populateProfileDepts(this.value);
                const ds = document.getElementById('profile-department');
                populateProfileSections(ds ? ds.value : '');
            });
        }
        const oldDeptSel = document.getElementById('profile-department');
        if (oldDeptSel) {
            const freshDeptSel = oldDeptSel.cloneNode(true);
            oldDeptSel.parentNode.replaceChild(freshDeptSel, oldDeptSel);
            freshDeptSel.addEventListener('change', function () {
                populateProfileSections(this.value);
            });
        }
        // ─────────────────────────────────────────────────────────────────────

        if (updateProfileForm) {
            const inputs = updateProfileForm.querySelectorAll('input, select');
            const saveChangesBtn = userProfileModal.querySelector('button[type="submit"]');

            if (readOnly) {
                inputs.forEach(input => input.disabled = true);
                if (saveChangesBtn) saveChangesBtn.style.display = 'none';
            } else {
                inputs.forEach(input => input.disabled = false);
                if (saveChangesBtn) saveChangesBtn.style.display = 'inline-block';
            }
        }

        // Close the drawer before opening modal
        if (profileDrawer) profileDrawer.classList.remove('open');
        userProfileModal.style.display = 'flex';
    }

    if (drawerEditUserBtn) {
        drawerEditUserBtn.addEventListener('click', () => {
            openUserProfileModal(false);
        });
    }

    function openFullUserProfilePage() {
        // Grab data from drawer
        const avatarSrc = document.getElementById('drawer-avatar').src;
        const nameText = document.getElementById('drawer-name').textContent;
        const emailText = document.getElementById('drawer-email').textContent;
        const roleHtml = document.getElementById('drawer-role').innerHTML;
        const deptText = document.getElementById('drawer-dept').textContent;

        const userId = profileDrawer ? (profileDrawer.getAttribute('data-user-id') || '-') : '-';

        document.getElementById('full-profile-avatar').src = avatarSrc;
        document.getElementById('full-profile-name').textContent = nameText;
        document.getElementById('full-profile-email').textContent = emailText;
        document.getElementById('full-profile-role').innerHTML = roleHtml;
        document.getElementById('full-profile-dept').textContent = deptText;

        // Populate status badge + toggle from usersData
        const statusUser = (typeof usersData !== 'undefined' && usersData) ? usersData.find(u => String(u.id) === String(userId)) : null;
        const isActive = statusUser ? (statusUser.status === 'Active' || statusUser.status === 'Online') : false;
        const statusText = statusUser ? statusUser.status : '-';
        const statusClass = statusUser ? statusUser.statusClass : '';
        const badge = document.getElementById('full-profile-status-badge');
        if (badge) badge.outerHTML = `<span id="full-profile-status-badge" class="badge ${statusClass}">${statusText}</span>`;

        const fullToggle = document.getElementById('full-profile-status-toggle');
        if (fullToggle) {
            fullToggle.setAttribute('data-id', userId);
            fullToggle.checked = isActive;
        }
        attachFullProfileStatusToggle();


        // find user in usersData to populate extra details
        const fullUser = (typeof usersData !== 'undefined' && usersData) ? usersData.find(u => String(u.id) === String(userId)) : null;

        const safeText = (elementId, value) => {
            const el = document.getElementById(elementId);
            if (el) el.textContent = value || '-';
        };

        safeText('full-profile-faculty', fullUser ? fullUser.faculty : '-');
        safeText('full-profile-inst-id', fullUser ? fullUser.institutional_id : '-');

        safeText('full-profile-section', fullUser ? fullUser.section : '-');

        safeText('full-profile-first-name', fullUser ? fullUser.first_name : '-');
        safeText('full-profile-middle-name', fullUser ? fullUser.middle_name : '-');
        safeText('full-profile-last-name', fullUser ? fullUser.last_name : '-');
        safeText('full-profile-phone-number', fullUser ? fullUser.phone_number : '-');
        safeText('full-profile-gpa', (fullUser && fullUser.role === 'Student') ? (fullUser.gpa || 'N/A') : '-');
        safeText('full-profile-recovery-email', fullUser ? fullUser.recovery_email : '-');


        const joinedElement = document.getElementById('full-profile-joined');
        if (joinedElement) {
            joinedElement.textContent = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
        }

        // Switch section
        const viewSections = document.querySelectorAll('.view-section');
        viewSections.forEach(v => v.classList.remove('active'));
        document.getElementById('full-user-profile-page').classList.add('active');

        const headerTitle = document.getElementById('section-title');
        if (headerTitle) headerTitle.textContent = "Full Profile";

        // Remove active class from nav items
        const navItems = document.querySelectorAll('.nav-item');
        navItems.forEach(n => n.classList.remove('active'));

        // Load activities (filter allLogsData)
        const activitiesContainer = document.getElementById('full-profile-activities');
        if (typeof allLogsData !== 'undefined' && allLogsData.length > 0) {
            const userLogs = allLogsData.filter(log => String(log.user_id) === String(userId) || log.email === emailText);
            if (userLogs.length > 0) {
                activitiesContainer.innerHTML = userLogs.slice(0, 15).map(log => `
                    <div style="display: flex; gap: 15px; padding-bottom: 10px; border-bottom: 1px solid var(--border);">
                        <div style="background: rgba(48, 86, 211, 0.1); width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: var(--primary); flex-shrink: 0;">
                            <span class="material-symbols-outlined" style="font-size: 20px;">${typeof getIconForAction === 'function' ? getIconForAction(log.action) : 'history'}</span>
                        </div>
                        <div>
                            <p style="margin: 0; font-size: 0.9rem; font-weight: 500; color: var(--text-dark);">${log.action} on ${log.entity_type || 'system'}</p>
                            <span style="font-size: 0.8rem; color: var(--text-muted);">${new Date(log.created_at).toLocaleString()} | IP: ${log.ip_address || 'N/A'}</span>
                        </div>
                    </div>
                `).join('');
            } else {
                activitiesContainer.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 20px;">No recent activities found for this user.</div>';
            }
        } else {
            activitiesContainer.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 20px;">No recent activities found or logs not loaded.</div>';
        }

        if (profileDrawer) profileDrawer.classList.remove('open');

        const resetPasswordBtn = document.getElementById('full-profile-reset-password-btn');
        if (resetPasswordBtn) {
            resetPasswordBtn.setAttribute('data-id', userId);
        }
    }

    if (drawerViewProfileBtn) {
        drawerViewProfileBtn.addEventListener('click', () => {
            openFullUserProfilePage();
        });
    }

    const fullProfileResetPasswordBtn = document.getElementById('full-profile-reset-password-btn');
    if (fullProfileResetPasswordBtn) {
        fullProfileResetPasswordBtn.addEventListener('click', async () => {
            const userId = fullProfileResetPasswordBtn.getAttribute('data-id');
            if (!userId || userId === '-') return;

            if (confirm('Are you sure you want to reset this user\'s password to the default (123456)?')) {
                try {
                    const response = await authFetch(`${API_BASE_URL}/users/${userId}/reset-password`, {
                        method: 'PATCH'
                    });
                    const result = await response.json();
                    if (result.success) {
                        alert(result.message || 'Password reset to default successfully.');
                    } else {
                        alert(`Error: ${result.message}`);
                    }
                } catch (error) {
                    console.error('Error resetting password:', error);
                    alert('An error occurred while resetting password.');
                }
            }
        });
    }

    // Add back button listener
    const backFromProfileBtn = document.getElementById('back-from-profile-btn');
    if (backFromProfileBtn) {
        backFromProfileBtn.addEventListener('click', () => {
            const viewSections = document.querySelectorAll('.view-section');
            viewSections.forEach(v => v.classList.remove('active'));
            document.getElementById('users').classList.add('active');

            const headerTitle = document.getElementById('section-title');
            if (headerTitle) headerTitle.textContent = "Users Directory";

            const navItems = document.querySelectorAll('.nav-item');
            navItems.forEach(n => n.classList.remove('active'));
            const userNav = document.querySelector('.nav-item[data-target="users"]');
            if (userNav) userNav.classList.add('active');
        });
    }

    if (closeProfileModalBtns) {
        closeProfileModalBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                if (userProfileModal) userProfileModal.style.display = 'none';
            });
        });
    }

    if (updateProfileForm) {
        updateProfileForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const userId = profileDrawer ? profileDrawer.getAttribute('data-user-id') : null;
            if (!userId) { alert('Error: User ID not found.'); return; }

            const submitBtn = userProfileModal ? userProfileModal.querySelector('button[type="submit"]') : null;
            const originalText = submitBtn ? submitBtn.innerHTML : '';
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:1rem;animation:spin 1s linear infinite">sync</span> Saving...';
            }

            try {
                const facultySel = document.getElementById('profile-faculty');
                const deptSel = document.getElementById('profile-department');
                const sectionSel = document.getElementById('profile-section');

                const selectedFaculty = facultySel ? (facultySel.value || '') : '';
                const selectedDeptId = deptSel ? (deptSel.value || '') : '';
                const selectedSection = sectionSel ? (sectionSel.value || '') : '';

                // Resolve department name from allDepartments using the selected ID
                const deptObj = allDepartments.find(d => String(d.id) === String(selectedDeptId));
                const selectedDeptName = deptObj ? deptObj.name : (deptSel ? deptSel.options[deptSel.selectedIndex]?.text : '');

                const payload = {
                    first_name: document.getElementById('profile-first-name')?.value?.trim() || '',
                    middle_name: document.getElementById('profile-middle-name')?.value?.trim() || '',
                    last_name: document.getElementById('profile-last-name')?.value?.trim() || '',
                    institutional_id: document.getElementById('profile-inst-id')?.value?.trim() || '',
                    phone_number: document.getElementById('profile-phone')?.value?.trim() || '',
                    recovery_email: document.getElementById('profile-recovery-email')?.value?.trim() || '',
                    year: document.getElementById('profile-year')?.value || '',
                    faculty: selectedFaculty,
                    department_id: selectedDeptId,
                    department: selectedDeptName,
                    section: selectedSection,
                    gpa: document.getElementById('profile-gpa')?.value || null,
                };

                const response = await authFetch(`${API_BASE_URL}/users/${userId}/profile`, {
                    method: 'PATCH',
                    body: JSON.stringify(payload),
                });
                const result = await response.json();

                if (result.success) {
                    if (userProfileModal) userProfileModal.style.display = 'none';
                    fetchUsers(); // Refresh the users table
                    alert('Profile updated successfully!');
                } else {
                    alert('Error: ' + (result.message || 'Failed to update profile.'));
                }
            } catch (err) {
                console.error('Error saving user profile:', err);
                alert('An error occurred while saving.');
            } finally {
                if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = originalText; }
            }
        });
    }

    async function fetchLogs() {
        try {
            const response = await authFetch(`${API_BASE_URL}/system/logs`);
            const result = await response.json();
            if (result.success) {
                allLogsData = result.data;
                updateEngagementChartData(allLogsData);
                renderActivityFeed(allLogsData);
                renderLogsTable(allLogsData);
                renderUserTable(); // Refresh user table with latest IP info
            }
        } catch (error) {
            console.error('Error fetching logs:', error);
        }
    }

    function renderActivityFeed(logs) {
        const feedContainer = document.querySelector('.feed-list');
        if (!feedContainer) return;

        // Filter for system/admin events for the dashboard preview
        const systemLogs = logs.filter(log => {
            const user = usersData.find(u => u.id === log.user_id || u.email === log.email);
            const role = user ? user.role.toLowerCase() : (log.email === 'system' || !log.email ? 'system' : 'unknown');
            return role === 'admin' || role === 'system' || role === 'administrator';
        });

        if (systemLogs.length === 0) {
            feedContainer.innerHTML = '<div style="padding: 20px; text-align: center; color: var(--text-muted);">No recent system events.</div>';
            return;
        }

        feedContainer.innerHTML = systemLogs.slice(0, 10).map(log => `
            <div class="feed-item">
                <div class="feed-icon" style="background: rgba(48, 86, 211, 0.1); color: var(--primary);">
                    <span class="material-symbols-outlined">${getIconForAction(log.action)}</span>
                </div>
                <div class="feed-content">
                    <p><strong>${log.first_name || 'System'} ${log.middle_name || ''}</strong> ${formatAction(log.action)} ${log.entity_type || ''}</p>
                    <span class="feed-time">${timeAgo(new Date(log.created_at))}</span>
                </div>
            </div>
        `).join('');
    }

    function renderLogsTable(logs) {
        const logsTableBody = document.getElementById('logs-table-body');
        if (!logsTableBody) return;

        const activeToggle = document.querySelector('#log-type-toggles .toggle-btn.active');
        const logType = activeToggle ? activeToggle.getAttribute('data-type') : 'system';

        const filteredLogs = logs.filter(log => {
            const user = usersData.find(u => u.id === log.user_id || u.email === log.email);
            const role = user ? user.role.toLowerCase() : (log.email === 'system' || !log.email ? 'system' : 'unknown');

            if (logType === 'system') {
                return role === 'admin' || role === 'system' || role === 'administrator';
            } else {
                return role === 'instructor' || role === 'student';
            }
        });

        if (filteredLogs.length === 0) {
            logsTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 60px; color: var(--text-muted);">
                <span class="material-symbols-outlined" style="font-size: 2rem; display: block; margin-bottom: 10px; opacity: 0.5;">history</span>
                No ${logType} activities recorded yet.</td></tr>`;
            return;
        }

        logsTableBody.innerHTML = filteredLogs.map(log => `
            <tr>
                <td class="text-muted">${new Date(log.created_at).toLocaleString()}</td>
                <td>${log.email || 'system'}</td>
                <td><span class="badge" style="background: #e0f2fe; color: #0369a1;">${log.action}</span></td>
                <td class="text-muted">${log.ip_address || 'N/A'}</td>
                <td>${log.action} on ${log.entity_type || 'system'}</td>
            </tr>
        `).join('');
    }

    // Log Type Toggle Listeners
    const logTypeToggles = document.getElementById('log-type-toggles');
    const exportLogsBtn = document.getElementById('export-logs-btn');

    if (logTypeToggles) {
        logTypeToggles.querySelectorAll('.toggle-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                logTypeToggles.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                renderLogsTable(allLogsData);
            });
        });
    }

    if (exportLogsBtn) {
        exportLogsBtn.addEventListener('click', () => {
            const activeToggle = document.querySelector('#log-type-toggles .toggle-btn.active');
            const logType = activeToggle ? activeToggle.getAttribute('data-type') : 'system';

            const filteredLogs = allLogsData.filter(log => {
                const user = usersData.find(u => u.id === log.user_id || u.email === log.email);
                const role = user ? user.role.toLowerCase() : (log.email === 'system' || !log.email ? 'system' : 'unknown');
                if (logType === 'system') {
                    return role === 'admin' || role === 'system' || role === 'administrator';
                } else {
                    return role === 'instructor' || role === 'student';
                }
            });

            if (filteredLogs.length === 0) {
                alert(`No ${logType} logs available to export.`);
                return;
            }

            // CSV Generation
            const headers = ['Timestamp', 'Email/User', 'Action', 'IP Address', 'Entity Type'];
            const csvRows = filteredLogs.map(log => [
                new Date(log.created_at).toLocaleString().replace(',', ''),
                log.email || 'system',
                log.action,
                log.ip_address || 'N/A',
                log.entity_type || 'system'
            ].map(val => `"${val}"`).join(','));

            const csvContent = [headers.join(','), ...csvRows].join('\n');
            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const fileName = `ELMS_${logType.toUpperCase()}_LOGS_${new Date().toISOString().slice(0, 10)}.csv`;

            link.setAttribute('href', url);
            link.setAttribute('download', fileName);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        });
    }

    function updateChartsWithData(deptBreakdown) {
        if (!pieCtx || !deptBreakdown) return;

        // Sort by count descending
        deptBreakdown.sort((a, b) => b.count - a.count);

        const chart = Chart.getChart(pieCtx);
        if (chart) {
            chart.data.labels = deptBreakdown.map(d => d.name);
            chart.data.datasets[0].data = deptBreakdown.map(d => d.count);
            chart.update();

            const legendContainer = document.querySelector('.donut-legend');
            if (legendContainer) {
                const total = deptBreakdown.reduce((sum, d) => sum + d.count, 0);
                const colors = chart.data.datasets[0].backgroundColor;

                const renderLegendItems = (items, colorOffset = 0) => {
                    return items.map((d, i) => `
                        <div class="legend-item" style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px;">
                            <span class="dot" style="width: 10px; height: 10px; border-radius: 50%; background: ${colors[(i + colorOffset) % colors.length]};"></span>
                            <span style="font-size: 0.85rem; color: var(--text-dark); flex: 1;">${d.name}</span>
                            <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted);">${Math.round((d.count / total) * 100)}%</span>
                        </div>
                    `).join('');
                };

                const INITIAL_LIMIT = 4;
                const visibleItems = deptBreakdown.slice(0, INITIAL_LIMIT);
                const hiddenItems = deptBreakdown.slice(INITIAL_LIMIT);

                legendContainer.innerHTML = `
                    <div id="visible-depts">${renderLegendItems(visibleItems)}</div>
                    ${hiddenItems.length > 0 ? `
                        <div id="hidden-depts" style="display: none;">${renderLegendItems(hiddenItems, INITIAL_LIMIT)}</div>
                        <button id="see-more-depts" style="background: transparent; border: none; color: var(--primary); font-size: 0.8rem; font-weight: 600; cursor: pointer; padding: 0; margin-top: 5px;">
                            See More (+${hiddenItems.length})
                        </button>
                    ` : ''}
                `;

                const seeMoreBtn = document.getElementById('see-more-depts');
                if (seeMoreBtn) {
                    seeMoreBtn.addEventListener('click', () => {
                        const hiddenEl = document.getElementById('hidden-depts');
                        if (hiddenEl.style.display === 'none') {
                            hiddenEl.style.display = 'block';
                            seeMoreBtn.textContent = 'See Less';
                        } else {
                            hiddenEl.style.display = 'none';
                            seeMoreBtn.textContent = `See More (+${hiddenItems.length})`;
                        }
                    });
                }
            }
        }
    }

    function getIconForAction(action) {
        if (action.includes('LOGIN')) return 'login';
        if (action.includes('CREATE')) return 'add_circle';
        if (action.includes('UPDATE')) return 'edit';
        if (action.includes('DELETE')) return 'delete';
        return 'history';
    }

    function formatAction(action) {
        return action.toLowerCase().replace(/_/g, ' ');
    }

    function timeAgo(date) {
        const seconds = Math.floor((new Date() - date) / 1000);
        let interval = seconds / 31536000;
        if (interval > 1) return Math.floor(interval) + " years ago";
        interval = seconds / 2592000;
        if (interval > 1) return Math.floor(interval) + " months ago";
        interval = seconds / 86400;
        if (interval > 1) return Math.floor(interval) + " days ago";
        interval = seconds / 3600;
        if (interval > 1) return Math.floor(interval) + " hours ago";
        interval = seconds / 60;
        if (interval > 1) return Math.floor(interval) + " minutes ago";
        return Math.floor(seconds) + " seconds ago";
    }

    // Select Users Mode Logic
    const toggleSelectModeBtn = document.getElementById('toggle-select-mode-btn');
    const toggleSelectText = document.getElementById('toggle-select-text');
    const usersTable = document.getElementById('users-table');

    if (toggleSelectModeBtn && usersTable) {
        toggleSelectModeBtn.addEventListener('click', () => {
            const isSelectMode = usersTable.classList.toggle('select-mode');

            if (isSelectMode) {
                toggleSelectText.textContent = 'Cancel Selection';
                toggleSelectModeBtn.classList.remove('btn-secondary');
                toggleSelectModeBtn.classList.add('btn-primary');
            } else {
                toggleSelectText.textContent = 'Select Users';
                toggleSelectModeBtn.classList.remove('btn-primary');
                toggleSelectModeBtn.classList.add('btn-secondary');

                // Uncheck all boxes
                const checkboxes = document.querySelectorAll('.row-checkbox');
                checkboxes.forEach(cb => {
                    cb.checked = false;
                    const tr = cb.closest('tr');
                    if (tr) tr.classList.remove('row-selected');
                });

                // Hide bulk action bar
                const bulkActionBar = document.getElementById('bulk-action-bar');
                if (bulkActionBar) bulkActionBar.style.display = 'none';
            }
        });
    }

    // --- 6. System Messaging Logic ---
    let selectedUsersForMessage = [];
    let selectedDeptsForMessage = [];
    const sendMessageModal = document.getElementById('send-message-modal');
    const openSendMessageModalBtn = document.getElementById('open-send-message-modal');
    const closeMessageModalBtns = document.querySelectorAll('.close-message-modal, .close-message-modal-btn');
    const sendMessageForm = document.getElementById('send-message-form');
    const messageRecipientType = document.getElementById('message-recipient-type');
    const individualRecipientsGroup = document.getElementById('individual-recipients-group');
    const filterRecipientsGroup = document.getElementById('filter-recipients-group');
    const messageSelectedBtn = document.getElementById('message-selected-btn');

    async function fetchSystemMessages() {
        try {
            const response = await authFetch(`${API_BASE_URL}/system-messages/sent`);
            const result = await response.json();
            if (result.success) {
                renderMessagesTable(result.data);
                updateMessageStats(result.data);
            }
        } catch (error) {
            console.error('Error fetching system messages:', error);
        }
    }

    function renderMessagesTable(messages) {
        const tableBody = document.getElementById('messages-table-body');
        if (!tableBody) return;

        if (messages.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="5" style="text-align: center; padding: 40px; color: var(--text-muted);">No messages sent yet.</td></tr>';
            return;
        }

        tableBody.innerHTML = messages.map(msg => {
            const date = new Date(msg.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            });

            let recipientsDisplay = '-';
            if (msg.recipient_type === 'all') {
                recipientsDisplay = 'All Users';
            } else if (msg.recipient_type === 'individual') {
                recipientsDisplay = `${msg.recipients ? msg.recipients.length : 0} Selected Users`;
            } else if (msg.recipient_type === 'filtered') {
                const f = msg.recipients;
                const parts = [];
                if (f.roles && f.roles.length > 0) parts.push(`Roles: ${f.roles.join(', ')}`);
                if (f.departments && f.departments.length > 0) parts.push(`Depts: ${f.departments.length}`);
                if (f.years && f.years.length > 0) parts.push(`Years: ${f.years.join(', ')}`);
                recipientsDisplay = parts.join(' | ') || 'Filters Applied';
            }

            return `
                <tr>
                    <td class="text-muted">${date}</td>
                    <td><strong>${msg.title}</strong></td>
                    <td><span class="badge ${msg.recipient_type === 'all' ? 'role-admin' : (msg.recipient_type === 'individual' ? 'role-instructor' : 'role-student')}">${msg.recipient_type.toUpperCase()}</span></td>
                    <td class="text-muted" title="${JSON.stringify(msg.recipients).replace(/"/g, '&quot;')}">${recipientsDisplay}</td>
                    <td style="text-align: center;">
                        <button class="btn btn-secondary btn-sm" onclick="alert('Message Content:\\n\\n${msg.content.replace(/'/g, "\\'").replace(/\n/g, "\\n")}')">View</button>
                    </td>
                </tr>
            `;
        }).join('');
    }

    function updateMessageStats(messages) {
        const totalEl = document.getElementById('total-messages-sent');
        const broadcastEl = document.getElementById('total-broadcasts');
        const directEl = document.getElementById('total-direct-messages');

        if (totalEl) totalEl.textContent = messages.length;
        if (broadcastEl) broadcastEl.textContent = messages.filter(m => m.recipient_type === 'all').length;
        if (directEl) directEl.textContent = messages.filter(m => m.recipient_type === 'individual').length;
    }

    if (openSendMessageModalBtn) {
        openSendMessageModalBtn.addEventListener('click', () => {
            selectedUsersForMessage = [];
            updateSelectedRecipientsUI();
            messageRecipientType.value = 'all';
            individualRecipientsGroup.style.display = 'none';
            filterRecipientsGroup.style.display = 'none';
            sendMessageModal.classList.add('show');
            populateDeptDatalist();
            selectedDeptsForMessage = [];
            updateSelectedDeptsUI();
        });
    }

    if (messageSelectedBtn) {
        messageSelectedBtn.addEventListener('click', () => {
            const selectedCheckboxes = document.querySelectorAll('.row-checkbox:checked');
            selectedUsersForMessage = Array.from(selectedCheckboxes).map(cb => {
                const tr = cb.closest('tr');
                const name = tr.querySelector('.user-name').textContent;
                return { id: cb.value, name: name };
            });

            if (selectedUsersForMessage.length === 0) {
                alert('Please select at least one user.');
                return;
            }

            messageRecipientType.value = 'individual';
            individualRecipientsGroup.style.display = 'block';
            filterRecipientsGroup.style.display = 'none';
            updateSelectedRecipientsUI();
            if (sendMessageModal) sendMessageModal.classList.add('show');
        });
    }

    const fullProfileMessageBtn = document.getElementById('full-profile-message-btn');
    if (fullProfileMessageBtn) {
        fullProfileMessageBtn.addEventListener('click', () => {
            const userId = profileDrawer ? profileDrawer.getAttribute('data-user-id') : null;
            if (!userId || !usersData) return;

            const user = usersData.find(u => String(u.id) === String(userId));
            if (!user) return;

            selectedUsersForMessage = [{ id: user.id, name: user.name }];
            if (messageRecipientType) messageRecipientType.value = 'individual';
            if (individualRecipientsGroup) individualRecipientsGroup.style.display = 'block';
            if (filterRecipientsGroup) filterRecipientsGroup.style.display = 'none';

            updateSelectedRecipientsUI();
            if (sendMessageModal) sendMessageModal.classList.add('show');
        });
    }

    function updateSelectedRecipientsUI() {
        const listContainer = document.getElementById('selected-recipients-list');
        if (!listContainer) return;

        listContainer.innerHTML = selectedUsersForMessage.map(user => `
            <span class="badge role-instructor" style="display: flex; align-items: center; gap: 5px; background: rgba(48, 86, 211, 0.1); color: var(--primary); padding: 4px 10px; border-radius: 6px;">
                ${user.name}
                <span class="material-symbols-outlined" style="font-size: 14px; cursor: pointer;" onclick="removeRecipientFromMessage('${user.id}')">close</span>
            </span>
        `).join('');

        if (selectedUsersForMessage.length === 0 && messageRecipientType.value === 'individual') {
            listContainer.innerHTML = '<span class="text-muted" style="font-size: 0.85rem;">No users selected. Select from Users directory.</span>';
        }
    }

    window.removeRecipientFromMessage = function (id) {
        selectedUsersForMessage = selectedUsersForMessage.filter(u => u.id !== id);
        updateSelectedRecipientsUI();
    };

    if (messageRecipientType) {
        messageRecipientType.addEventListener('change', (e) => {
            const type = e.target.value;
            individualRecipientsGroup.style.display = type === 'individual' ? 'block' : 'none';
            filterRecipientsGroup.style.display = type === 'filtered' ? 'block' : 'none';

            if (type === 'filtered') {
                populateDeptDatalist();
            }
        });
    }

    function populateDeptDatalist() {
        const datalist = document.getElementById('msg-dept-datalist');
        if (!datalist) return;

        const sortedDepts = [...allDepartments].sort((a, b) => a.name.localeCompare(b.name));
        datalist.innerHTML = sortedDepts.map(d => `<option value="${d.name}">`).join('');
    }

    const msgDeptInput = document.getElementById('msg-dept-input');
    if (msgDeptInput) {
        msgDeptInput.addEventListener('input', (e) => {
            const val = e.target.value.trim();
            const dept = allDepartments.find(d => d.name === val);
            if (dept && !selectedDeptsForMessage.includes(val)) {
                selectedDeptsForMessage.push(val);
                e.target.value = '';
                updateSelectedDeptsUI();
            }
        });
    }

    function updateSelectedDeptsUI() {
        const list = document.getElementById('msg-selected-depts-list');
        if (!list) return;
        list.innerHTML = selectedDeptsForMessage.map(dept => `
            <span class="badge role-admin" style="display: flex; align-items: center; gap: 5px; background: rgba(16, 185, 129, 0.1); color: #10b981; padding: 4px 10px; border-radius: 6px;">
                ${dept}
                <span class="material-symbols-outlined" style="font-size: 14px; cursor: pointer;" onclick="removeDeptFromMessage('${dept}')">close</span>
            </span>
        `).join('');
    }

    window.removeDeptFromMessage = function (dept) {
        selectedDeptsForMessage = selectedDeptsForMessage.filter(d => d !== dept);
        updateSelectedDeptsUI();
    };

    // Recipient Search Logic
    const recipientSearchInput = document.getElementById('recipient-search-input');
    const recipientSearchResults = document.getElementById('recipient-search-results');

    if (recipientSearchInput) {
        recipientSearchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase().trim();
            if (query.length < 2) {
                recipientSearchResults.style.display = 'none';
                return;
            }

            const matches = usersData.filter(u =>
                (u.name.toLowerCase().includes(query) || u.email.toLowerCase().includes(query)) &&
                !selectedUsersForMessage.some(s => s.id === u.id)
            ).slice(0, 5);

            if (matches.length > 0) {
                recipientSearchResults.innerHTML = matches.map(u => `
                    <div class="search-result-item" style="padding: 10px; cursor: pointer; border-bottom: 1px solid #eee;" onclick="addRecipientToMessage('${u.id}', '${u.name.replace(/'/g, "\\'")}')">
                        <div style="font-weight: 600; font-size: 0.85rem;">${u.name}</div>
                        <div style="font-size: 0.75rem; color: var(--text-muted);">${u.email} | ${u.role}</div>
                    </div>
                `).join('');
                recipientSearchResults.style.display = 'block';
            } else {
                recipientSearchResults.style.display = 'none';
            }
        });
    }

    window.addRecipientToMessage = function (id, name) {
        if (!selectedUsersForMessage.some(u => u.id === id)) {
            selectedUsersForMessage.push({ id, name });
            updateSelectedRecipientsUI();
        }
        recipientSearchInput.value = '';
        recipientSearchResults.style.display = 'none';
    };

    closeMessageModalBtns.forEach(btn => {
        btn.addEventListener('click', () => sendMessageModal.classList.remove('show'));
    });

    if (sendMessageForm) {
        sendMessageForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const type = messageRecipientType.value;
            const title = document.getElementById('message-title').value;
            const content = document.getElementById('message-content').value;

            let recipients = null;
            if (type === 'individual') {
                recipients = selectedUsersForMessage.map(u => u.id);
                if (recipients.length === 0) {
                    alert('Please select at least one recipient.');
                    return;
                }
            } else if (type === 'filtered') {
                const roles = Array.from(document.querySelectorAll('input[name="target-role"]:checked')).map(cb => cb.value);
                const years = Array.from(document.querySelectorAll('input[name="target-year"]:checked')).map(cb => cb.value);
                recipients = { roles, years, departments: selectedDeptsForMessage };
            }

            try {
                const btn = document.getElementById('confirm-send-message');
                btn.disabled = true;
                const originalHtml = btn.innerHTML;
                btn.innerHTML = 'Sending...';

                const response = await authFetch(`${API_BASE_URL}/system-messages/send`, {
                    method: 'POST',
                    body: JSON.stringify({
                        title,
                        content,
                        recipient_type: type,
                        recipients
                    })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Message sent successfully!');
                    sendMessageModal.classList.remove('show');
                    sendMessageForm.reset();
                    fetchSystemMessages();
                } else {
                    alert('Failed to send message: ' + result.message);
                }
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            } catch (error) {
                console.error('Error sending message:', error);
                alert('An error occurred while sending the message.');
                const btn = document.getElementById('confirm-send-message');
                btn.disabled = false;
                btn.innerHTML = '<span class="material-symbols-outlined">send</span> Send Message';
            }
        });
    }

    // Academic Calendar Modal Logic
    const calendarModal = document.getElementById('upload-calendar-modal');
    const openCalendarModalBtn = document.getElementById('open-upload-calendar-modal');
    const closeCalendarModalBtns = document.querySelectorAll('.close-calendar-modal, .close-calendar-modal-btn');
    const uploadCalendarForm = document.getElementById('upload-calendar-form');
    const calendarDropZone = document.getElementById('calendar-drop-zone');
    const calendarFileInput = document.getElementById('actual-calendar-file');
    const calendarFileName = document.getElementById('calendar-file-name');

    if (openCalendarModalBtn) {
        openCalendarModalBtn.addEventListener('click', () => {
            if (calendarModal) calendarModal.classList.add('show');
        });
    }

    closeCalendarModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (calendarModal) calendarModal.classList.remove('show');
        });
    });

    if (calendarDropZone && calendarFileInput) {
        calendarDropZone.addEventListener('click', () => calendarFileInput.click());
        calendarFileInput.addEventListener('change', () => {
            const file = calendarFileInput.files[0];
            if (file) {
                calendarFileName.textContent = file.name;
                calendarFileName.style.color = 'var(--primary)';
                calendarDropZone.style.borderColor = 'var(--primary)';
            }
        });

        // Simple drag and drop
        calendarDropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            calendarDropZone.style.borderColor = 'var(--primary)';
            calendarDropZone.style.background = 'rgba(48, 86, 211, 0.05)';
        });

        calendarDropZone.addEventListener('dragleave', () => {
            calendarDropZone.style.borderColor = '#cbd5e1';
            calendarDropZone.style.background = '#f8fafc';
        });

        calendarDropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            const files = e.dataTransfer.files;
            if (files.length) {
                calendarFileInput.files = files;
                calendarFileName.textContent = files[0].name;
                calendarFileName.style.color = 'var(--primary)';
            }
        });
    }

    if (uploadCalendarForm) {
        uploadCalendarForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = document.getElementById('submit-calendar-btn');
            const progressContainer = document.getElementById('calendar-upload-progress-container');
            const progressBar = document.getElementById('calendar-upload-progress-bar');
            const progressPercent = document.getElementById('calendar-upload-percentage');
            const statusText = document.getElementById('calendar-upload-status-text');

            const formData = new FormData();
            formData.append('title', document.getElementById('calendar-title-input').value);
            formData.append('academic_year', document.getElementById('calendar-year-input').value);

            const fileItem = calendarFileInput.files[0];
            if (!fileItem) {
                alert('Please select a calendar file to upload');
                return;
            }
            formData.append('file', fileItem);

            try {
                submitBtn.disabled = true;
                progressContainer.style.display = 'block';
                statusText.textContent = 'Uploading Calendar...';

                const xhr = new XMLHttpRequest();
                xhr.open('POST', `${API_BASE_URL}/calendars/upload`, true);
                xhr.setRequestHeader('Authorization', `Bearer ${localStorage.getItem('token')}`);

                xhr.upload.onprogress = (event) => {
                    if (event.lengthComputable) {
                        const percent = Math.round((event.loaded / event.total) * 100);
                        progressBar.style.width = percent + '%';
                        progressPercent.textContent = percent + '%';
                    }
                };

                xhr.onload = function () {
                    try {
                        const response = JSON.parse(xhr.responseText);
                        if (xhr.status >= 200 && xhr.status < 300 && response.success) {
                            statusText.textContent = 'Upload Successful!';
                            statusText.style.color = '#16a34a';
                            setTimeout(() => {
                                if (calendarModal) calendarModal.classList.remove('show');
                                uploadCalendarForm.reset();
                                progressContainer.style.display = 'none';
                                submitBtn.disabled = false;
                                calendarFileName.textContent = 'Supported: .pdf, .jpg, .png';
                                fetchCalendars();
                            }, 1200);
                        } else {
                            alert('Upload failed: ' + (response.message || 'Unknown error'));
                            submitBtn.disabled = false;
                            progressContainer.style.display = 'none';
                        }
                    } catch (e) {
                        console.error('Json parse error:', xhr.responseText);
                        alert('Upload failed: Server returned an invalid response. This often happens if the backend route is missing or the server is down.');
                        submitBtn.disabled = false;
                        progressContainer.style.display = 'none';
                    }
                };

                xhr.onerror = () => { throw new Error('Network error during upload'); };
                xhr.send(formData);

            } catch (error) {
                console.error('Calendar Upload Error:', error);
                alert('Error: ' + error.message);
                submitBtn.disabled = false;
                progressContainer.style.display = 'none';
            }
        });
    }

    let allCalendars = [];
    async function fetchCalendars() {
        try {
            const response = await authFetch(`${API_BASE_URL}/calendars`);
            const result = await response.json();
            if (result.success) {
                allCalendars = result.data;
                renderCalendars();
            }
        } catch (error) {
            console.error('Error fetching calendars:', error);
        }
    }

    function renderCalendars() {
        const container = document.getElementById('calendars-list-container');
        if (!container) return;

        if (allCalendars.length === 0) {
            container.innerHTML = `
                <div class="card" style="padding: 40px; text-align: center;">
                    <span class="material-symbols-outlined" style="font-size: 3rem; color: var(--text-muted); margin-bottom: 15px; display: block;">event_available</span>
                    <h3 style="margin-bottom: 8px;">No Academic Calendars Found</h3>
                    <p class="text-muted">Upload university calendars to share important dates with students and staff.</p>
                </div>
            `;
            return;
        }

        let html = `
            <div class="card table-card">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th>Academic Calendar</th>
                            <th>Year</th>
                            <th>Uploaded By</th>
                            <th>Upload Date</th>
                            <th style="text-align: center;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
        `;

        allCalendars.forEach(cal => {
            const date = new Date(cal.created_at).toLocaleDateString('en-US', {
                year: 'numeric', month: 'short', day: 'numeric'
            });

            html += `
                <tr>
                    <td>
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <span class="material-symbols-outlined" style="color: var(--primary);">calendar_month</span>
                            <span style="font-weight: 600;">${cal.title}</span>
                        </div>
                    </td>
                    <td><span class="badge" style="background: #e0f2fe; color: #0369a1;">${cal.academic_year}</span></td>
                    <td class="text-muted">${cal.uploaded_by_name || 'Admin'}</td>
                    <td class="text-muted">${date}</td>
                    <td style="text-align: center;">
                        <div style="display: flex; gap: 8px; justify-content: center;">
                            <a href="${API_BASE_URL.replace('/api', '')}/${cal.file_path.replace(/\\/g, '/')}" target="_blank" class="btn btn-secondary btn-sm" title="View">
                                <span class="material-symbols-outlined" style="font-size: 1.1rem;">visibility</span>
                            </a>
                            <button class="btn btn-secondary btn-sm" onclick="deleteCalendarHandler('${cal.id}')" style="color: #ef4444;">
                                <span class="material-symbols-outlined" style="font-size: 1.1rem;">delete</span>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        });

        html += `</tbody></table></div>`;
        container.innerHTML = html;
    }

    async function deleteCalendarHandler(id) {
        if (!confirm('Permanently delete this calendar?')) return;
        try {
            const response = await authFetch(`${API_BASE_URL}/calendars/${id}`, { method: 'DELETE' });
            const result = await response.json();
            if (result.success) {
                fetchCalendars();
            } else {
                alert('Error: ' + result.message);
            }
        } catch (error) {
            console.error('Delete error:', error);
        }
    }
    window.deleteCalendarHandler = deleteCalendarHandler;

    // Add listener to fetch calendars when navigating to the tab
    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const target = item.getAttribute('data-target');
            if (target === 'academic-calendars') {
                fetchCalendars();
            }
        });
    });

    function initReportsPage() {
        const exportUsersBtn = document.querySelector('#reports .btn-primary');
        const exportEnrollmentsBtn = document.querySelector('#reports .btn-secondary');

        if (exportUsersBtn && !exportUsersBtn.hasListener) {
            exportUsersBtn.addEventListener('click', async () => {
                try {
                    exportUsersBtn.disabled = true;
                    const originalHtml = exportUsersBtn.innerHTML;
                    exportUsersBtn.innerHTML = '<span class="material-symbols-outlined" style="animation: spin 2s linear infinite; vertical-align: middle;">sync</span> Exporting...';

                    const response = await authFetch(`${API_BASE_URL}/system/export/users`);
                    const result = await response.json();

                    if (result.success) {
                        downloadCSV(result.data, 'user_activity_report.csv');
                    } else {
                        alert('Export failed: ' + result.message);
                    }
                    exportUsersBtn.innerHTML = originalHtml;
                    exportUsersBtn.disabled = false;
                } catch (error) {
                    console.error('Export error:', error);
                    alert('Export failed');
                    exportUsersBtn.disabled = false;
                }
            });
            exportUsersBtn.hasListener = true;
        }

        if (exportEnrollmentsBtn && !exportEnrollmentsBtn.hasListener) {
            exportEnrollmentsBtn.addEventListener('click', async () => {
                try {
                    exportEnrollmentsBtn.disabled = true;
                    const originalHtml = exportEnrollmentsBtn.innerHTML;
                    exportEnrollmentsBtn.innerHTML = '<span class="material-symbols-outlined" style="animation: spin 2s linear infinite; vertical-align: middle;">sync</span> Exporting...';

                    const response = await authFetch(`${API_BASE_URL}/system/export/enrollments`);
                    const result = await response.json();

                    if (result.success) {
                        downloadCSV(result.data, 'course_enrollments_report.csv');
                    } else {
                        alert('Export failed: ' + result.message);
                    }
                    exportEnrollmentsBtn.innerHTML = originalHtml;
                    exportEnrollmentsBtn.disabled = false;
                } catch (error) {
                    console.error('Export error:', error);
                    alert('Export failed');
                    exportEnrollmentsBtn.disabled = false;
                }
            });
            exportEnrollmentsBtn.hasListener = true;
        }
    }

    function downloadCSV(data, fileName) {
        if (!data || !data.length) {
            alert('No data available to export');
            return;
        }
        const headers = Object.keys(data[0]);
        const csvRows = [
            headers.join(','),
            ...data.map(row => headers.map(header => {
                let val = row[header] === null ? '' : row[header];
                if (typeof val === 'string') val = val.replace(/"/g, '""');
                return `"${val}"`;
            }).join(','))
        ].join('\n');

        const blob = new Blob([csvRows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', fileName);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // --- 7. Settings & Maintenance Logic ---

    // Calendar conversion helpers
    function gregorianToEthiopian(gYear) {
        // Approximate: Ethiopian year = Gregorian year - 8 (after Sept 11) or -7 (before)
        // For simplicity we use the common academic approximation: G.C. - 8
        return gYear - 8;
    }
    function ethiopianToGregorian(eYear) {
        return eYear + 8;
    }

    let currentCalendarSystem = 'ethiopian'; // 'ethiopian' or 'gregorian'
    let currentAcademicYear = 2018; // default Ethiopian year

    function updateAcademicYearDisplay() {
        const displayEl = document.getElementById('academic-year-display');
        const suffixEl = document.getElementById('academic-year-suffix');
        const convertedEl = document.getElementById('academic-year-converted');
        const hiddenYear = document.getElementById('settings-academic-year');
        const hiddenSystem = document.getElementById('settings-calendar-system');

        if (!displayEl) return;

        displayEl.textContent = currentAcademicYear;
        if (hiddenYear) hiddenYear.value = currentAcademicYear;
        if (hiddenSystem) hiddenSystem.value = currentCalendarSystem;

        if (currentCalendarSystem === 'ethiopian') {
            suffixEl.textContent = 'E.C.';
            const gc = ethiopianToGregorian(currentAcademicYear);
            convertedEl.textContent = `≈ ${gc} G.C.`;
        } else {
            suffixEl.textContent = 'G.C.';
            const ec = gregorianToEthiopian(currentAcademicYear);
            convertedEl.textContent = `≈ ${ec} E.C.`;
        }
    }

    function setCalendarToggleActive(system) {
        const ethBtn = document.getElementById('cal-toggle-ethiopian');
        const gregBtn = document.getElementById('cal-toggle-gregorian');
        if (!ethBtn || !gregBtn) return;

        if (system === 'ethiopian') {
            ethBtn.style.background = 'var(--primary)';
            ethBtn.style.color = 'white';
            ethBtn.style.boxShadow = '0 2px 8px rgba(48,86,211,0.25)';
            gregBtn.style.background = 'transparent';
            gregBtn.style.color = 'var(--text-muted)';
            gregBtn.style.boxShadow = 'none';
        } else {
            gregBtn.style.background = 'var(--primary)';
            gregBtn.style.color = 'white';
            gregBtn.style.boxShadow = '0 2px 8px rgba(48,86,211,0.25)';
            ethBtn.style.background = 'transparent';
            ethBtn.style.color = 'var(--text-muted)';
            ethBtn.style.boxShadow = 'none';
        }
    }

    // Calendar toggle buttons
    const calToggleEth = document.getElementById('cal-toggle-ethiopian');
    const calToggleGreg = document.getElementById('cal-toggle-gregorian');

    if (calToggleEth) {
        calToggleEth.addEventListener('click', () => {
            if (currentCalendarSystem === 'ethiopian') return;
            // Convert current year from Gregorian to Ethiopian
            currentAcademicYear = gregorianToEthiopian(currentAcademicYear);
            currentCalendarSystem = 'ethiopian';
            setCalendarToggleActive('ethiopian');
            updateAcademicYearDisplay();
        });
    }
    if (calToggleGreg) {
        calToggleGreg.addEventListener('click', () => {
            if (currentCalendarSystem === 'gregorian') return;
            // Convert current year from Ethiopian to Gregorian
            currentAcademicYear = ethiopianToGregorian(currentAcademicYear);
            currentCalendarSystem = 'gregorian';
            setCalendarToggleActive('gregorian');
            updateAcademicYearDisplay();
        });
    }

    // Manual year toggle & apply
    const manualToggle = document.getElementById('academic-year-manual-toggle');
    const manualWrapper = document.getElementById('academic-year-manual-input-wrapper');
    const manualInput = document.getElementById('academic-year-manual-input');
    const manualApply = document.getElementById('academic-year-manual-apply');

    if (manualToggle && manualWrapper) {
        manualToggle.addEventListener('change', () => {
            manualWrapper.style.display = manualToggle.checked ? 'block' : 'none';
            if (manualToggle.checked && manualInput) {
                manualInput.value = currentAcademicYear;
                manualInput.focus();
            }
        });
    }
    if (manualApply && manualInput) {
        manualApply.addEventListener('click', () => {
            const val = parseInt(manualInput.value);
            if (isNaN(val) || val < 2000 || val > 2100) {
                alert('Please enter a valid year between 2000 and 2100.');
                return;
            }
            currentAcademicYear = val;
            updateAcademicYearDisplay();
        });
        manualInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); manualApply.click(); }
        });
    }

    async function fetchSystemSettings() {
        try {
            const response = await authFetch(`${API_BASE_URL}/system/config`);
            const result = await response.json();

            if (result.success) {
                systemConfig = result.data;
                const semSel = document.getElementById('settings-semester');
                const maintToggle = document.getElementById('settings-maintenance-mode');
                const regToggle = document.getElementById('settings-allow-registration');

                // Load calendar system & year
                currentCalendarSystem = systemConfig.calendar_system || 'ethiopian';
                const savedYear = systemConfig.current_academic_year || '';
                // Handle legacy "2025/26" format → convert to single Ethiopian year
                if (savedYear.includes('/')) {
                    const baseYear = parseInt(savedYear.split('/')[0]);
                    currentAcademicYear = gregorianToEthiopian(baseYear);
                    currentCalendarSystem = 'ethiopian';
                } else {
                    currentAcademicYear = parseInt(savedYear) || gregorianToEthiopian(new Date().getFullYear());
                }
                setCalendarToggleActive(currentCalendarSystem);
                updateAcademicYearDisplay();

                if (semSel) semSel.value = systemConfig.current_semester || '1';
                if (maintToggle) maintToggle.checked = systemConfig.maintenance_mode === 'true';
                if (regToggle) regToggle.checked = systemConfig.allow_registration === 'true';

                // Auto Backup settings
                const autoBackupEnabled = document.getElementById('settings-auto-backup-enabled');
                const autoBackupFreq = document.getElementById('settings-auto-backup-frequency');
                const autoBackupTime = document.getElementById('settings-auto-backup-time');

                if (autoBackupEnabled) autoBackupEnabled.checked = systemConfig.auto_backup_enabled === 'true';
                if (autoBackupFreq) autoBackupFreq.value = systemConfig.auto_backup_frequency || 'daily';
                if (autoBackupTime) autoBackupTime.value = systemConfig.auto_backup_time || '00:00';

                // Ensure defaults of '123321' are seeded into systemConfig if not yet set
                if (!systemConfig.delete_user_password) systemConfig.delete_user_password = '123321';
                if (!systemConfig.backup_lock_password) systemConfig.backup_lock_password = '123321';
            }
        } catch (error) {
            console.error('Error fetching settings:', error);
        }
    }

    async function updateSystemSettings(updates) {
        try {
            const response = await authFetch(`${API_BASE_URL}/system/config`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(updates)
            });
            const result = await response.json();
            if (result.success) {
                // Update local config
                Object.assign(systemConfig, updates);
            }
            return result.success;
        } catch (error) {
            console.error('Error updating settings:', error);
            return false;
        }
    }

    // Change Admin Password
    const changeAdminPassBtn = document.getElementById('btn-change-admin-pass');
    if (changeAdminPassBtn) {
        // Live confirm-match feedback
        const adminNewPass = document.getElementById('settings-admin-new-pass');
        const adminConfirmPass = document.getElementById('settings-admin-confirm-pass');
        const adminMatchMsg = document.getElementById('settings-admin-pass-match-msg');

        function checkAdminPassMatch() {
            if (!adminConfirmPass.value) { adminMatchMsg.style.display = 'none'; return; }
            const match = adminNewPass.value === adminConfirmPass.value;
            adminMatchMsg.style.display = 'block';
            adminMatchMsg.textContent = match ? '✓ Passwords match' : '✗ Passwords do not match';
            adminMatchMsg.style.color = match ? '#10b981' : '#ef4444';
        }
        if (adminNewPass) adminNewPass.addEventListener('input', checkAdminPassMatch);
        if (adminConfirmPass) adminConfirmPass.addEventListener('input', checkAdminPassMatch);

        changeAdminPassBtn.addEventListener('click', async () => {
            const currentPassword = document.getElementById('settings-admin-old-pass').value;
            const newPassword = document.getElementById('settings-admin-new-pass').value;
            const confirmPassword = document.getElementById('settings-admin-confirm-pass').value;

            if (!currentPassword || !newPassword || !confirmPassword) {
                alert('Please fill in all three password fields.');
                return;
            }

            if (newPassword !== confirmPassword) {
                alert('New password and confirmation do not match. Please re-enter.');
                document.getElementById('settings-admin-confirm-pass').focus();
                return;
            }

            changeAdminPassBtn.disabled = true;
            changeAdminPassBtn.textContent = 'Changing...';

            try {
                const response = await authFetch(`${API_BASE_URL}/users/change-password`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ currentPassword, newPassword })
                });
                const result = await response.json();

                if (result.success) {
                    alert('Admin password changed successfully');
                    document.getElementById('settings-admin-old-pass').value = '';
                    document.getElementById('settings-admin-new-pass').value = '';
                    document.getElementById('settings-admin-confirm-pass').value = '';
                    if (adminMatchMsg) adminMatchMsg.style.display = 'none';
                } else {
                    alert('Error: ' + result.message);
                }
            } catch (err) {
                alert('Connection error');
            } finally {
                changeAdminPassBtn.disabled = false;
                changeAdminPassBtn.textContent = 'Update Password';
            }
        });
    }

    // --- Helper: build live match-feedback watcher ---
    function setupPassMatchWatcher(newId, confirmId, msgId) {
        const newEl = document.getElementById(newId);
        const confEl = document.getElementById(confirmId);
        const msgEl = document.getElementById(msgId);
        if (!newEl || !confEl || !msgEl) return;
        function check() {
            if (!confEl.value) { msgEl.style.display = 'none'; return; }
            const match = newEl.value === confEl.value;
            msgEl.style.display = 'block';
            msgEl.textContent = match ? '✓ Passwords match' : '✗ Passwords do not match';
            msgEl.style.color = match ? '#10b981' : '#ef4444';
        }
        newEl.addEventListener('input', check);
        confEl.addEventListener('input', check);
    }
    setupPassMatchWatcher('settings-delete-user-pass', 'settings-delete-user-confirm-pass', 'settings-delete-pass-match-msg');
    setupPassMatchWatcher('settings-backup-lock-pass', 'settings-backup-lock-confirm-pass', 'settings-backup-pass-match-msg');

    // --- Save Delete Users Password (separate button) ---
    const saveDeletePassBtn = document.getElementById('btn-save-delete-password');
    if (saveDeletePassBtn) {
        saveDeletePassBtn.addEventListener('click', async () => {
            const oldVal = document.getElementById('settings-delete-user-old-pass').value;
            const newVal = document.getElementById('settings-delete-user-pass').value;
            const confVal = document.getElementById('settings-delete-user-confirm-pass').value;

            if (!oldVal || !newVal || !confVal) { alert('Please fill in all three fields.'); return; }
            if (newVal !== confVal) { alert('New password and confirmation do not match.'); document.getElementById('settings-delete-user-confirm-pass').focus(); return; }
            if (oldVal !== (systemConfig.delete_user_password || '123321')) { alert('Current Delete Password is incorrect.'); document.getElementById('settings-delete-user-old-pass').focus(); return; }

            saveDeletePassBtn.disabled = true;
            saveDeletePassBtn.textContent = 'Saving...';
            const success = await updateSystemSettings({ delete_user_password: newVal });
            if (success) {
                alert('Delete Users password updated successfully.');
                togglePwdPanel('delete'); // close panel (clears fields)
            } else {
                alert('Failed to update password.');
            }
            saveDeletePassBtn.disabled = false;
            saveDeletePassBtn.textContent = 'Update Password';
        });
    }

    // --- Save Backup Encryption Key (separate button) ---
    const saveBackupPassBtn = document.getElementById('btn-save-backup-password');
    if (saveBackupPassBtn) {
        saveBackupPassBtn.addEventListener('click', async () => {
            const oldVal = document.getElementById('settings-backup-lock-old-pass').value;
            const newVal = document.getElementById('settings-backup-lock-pass').value;
            const confVal = document.getElementById('settings-backup-lock-confirm-pass').value;

            if (!oldVal || !newVal || !confVal) { alert('Please fill in all three fields.'); return; }
            if (newVal !== confVal) { alert('New key and confirmation do not match.'); document.getElementById('settings-backup-lock-confirm-pass').focus(); return; }
            if (oldVal !== (systemConfig.backup_lock_password || '123321')) { alert('Current Backup Key is incorrect.'); document.getElementById('settings-backup-lock-old-pass').focus(); return; }

            saveBackupPassBtn.disabled = true;
            saveBackupPassBtn.textContent = 'Saving...';
            const success = await updateSystemSettings({ backup_lock_password: newVal });
            if (success) {
                alert('Backup Encryption Key updated successfully.');
                togglePwdPanel('backup'); // close panel (clears fields)
            } else {
                alert('Failed to update key.');
            }
            saveBackupPassBtn.disabled = false;
            saveBackupPassBtn.textContent = 'Update Key';
        });
    }

    // Trigger Manual Backup
    const backupBtn = document.getElementById('trigger-manual-backup');
    if (backupBtn) {
        backupBtn.addEventListener('click', async () => {
            const icon = backupBtn.querySelector('.backup-icon');
            const text = backupBtn.querySelector('.backup-text');
            const msg = document.getElementById('backup-status-msg');

            backupBtn.disabled = true;
            if (icon) icon.style.animation = 'spin 1.5s linear infinite';
            if (text) text.textContent = 'Processing Backup...';

            try {
                const response = await authFetch(`${API_BASE_URL}/system/backup`, { method: 'POST' });
                const result = await response.json();

                if (result.success && result.downloadUrl) {
                    // Fetch the file as a blob using authFetch to include token
                    const downloadRes = await authFetch(`${API_BASE_URL}${result.downloadUrl}`);
                    const blob = await downloadRes.blob();

                    // Create a temporal URL for the blob and trigger download
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.style.display = 'none';
                    a.href = url;
                    a.download = result.fileName || 'backup.zip';
                    document.body.appendChild(a);
                    a.click();

                    // Cleanup
                    setTimeout(() => {
                        window.URL.revokeObjectURL(url);
                        document.body.removeChild(a);
                    }, 100);

                    if (msg) {
                        msg.textContent = 'Backup completed and downloaded!';
                        msg.style.display = 'block';
                        msg.style.color = '#059669';
                    }
                }
            } catch (err) {
                if (msg) {
                    msg.textContent = 'Backup failed: ' + err.message;
                    msg.style.display = 'block';
                    msg.style.color = '#dc2626';
                }
            } finally {
                if (icon) icon.style.animation = 'none';
                if (text) text.textContent = 'Trigger Manual Backup';
                backupBtn.disabled = false;
                setTimeout(() => { if (msg) msg.style.display = 'none'; }, 5000);
            }
        });
    }

    // Save Academic Config
    const saveAcademicBtn = document.getElementById('save-academic-settings');
    if (saveAcademicBtn) {
        saveAcademicBtn.addEventListener('click', async () => {
            const updates = {
                current_academic_year: document.getElementById('settings-academic-year').value,
                calendar_system: document.getElementById('settings-calendar-system').value,
                current_semester: document.getElementById('settings-semester').value
            };
            saveAcademicBtn.disabled = true;
            saveAcademicBtn.textContent = 'Saving...';
            const res = await updateSystemSettings(updates);
            if (res) alert('Academic configuration saved.');
            saveAcademicBtn.disabled = false;
            saveAcademicBtn.textContent = 'Save Config';
        });
    }

    // Save Auto Backup Config
    const saveAutoBackupBtn = document.getElementById('save-auto-backup-settings');
    if (saveAutoBackupBtn) {
        saveAutoBackupBtn.addEventListener('click', async () => {
            const updates = {
                auto_backup_enabled: document.getElementById('settings-auto-backup-enabled').checked.toString(),
                auto_backup_frequency: document.getElementById('settings-auto-backup-frequency').value,
                auto_backup_time: document.getElementById('settings-auto-backup-time').value
            };
            saveAutoBackupBtn.disabled = true;
            saveAutoBackupBtn.textContent = 'Saving...';
            const res = await updateSystemSettings(updates);
            if (res) alert('Auto backup configuration saved.');
            saveAutoBackupBtn.disabled = false;
            saveAutoBackupBtn.textContent = 'Save Config';
        });
    }

    // Maintenance Mode
    const maintenanceToggle = document.getElementById('settings-maintenance-mode');
    if (maintenanceToggle) {
        maintenanceToggle.addEventListener('change', async () => {
            await updateSystemSettings({ maintenance_mode: maintenanceToggle.checked });
        });
    }

    // Registration Toggle
    const registrationToggle = document.getElementById('settings-allow-registration');
    if (registrationToggle) {
        registrationToggle.addEventListener('change', async () => {
            await updateSystemSettings({ allow_registration: registrationToggle.checked });
        });
    }

    // Dark Mode Toggle
    const darkModeToggle = document.getElementById('settings-dark-mode');
    if (darkModeToggle) {
        if (localStorage.getItem('admin-theme') === 'dark') {
            document.body.classList.add('dark-theme');
            darkModeToggle.checked = true;
        }
        darkModeToggle.addEventListener('change', () => {
            if (darkModeToggle.checked) {
                document.body.classList.add('dark-theme');
                localStorage.setItem('admin-theme', 'dark');
            } else {
                document.body.classList.remove('dark-theme');
                localStorage.setItem('admin-theme', 'light');
            }
        });
    }

    // Final Initialization
    if (localStorage.getItem('token')) {
        initDashboard();
        // Update admin name in UI
        const adminData = JSON.parse(localStorage.getItem('adminUser') || '{}');
        const adminNameElements = document.querySelectorAll('.admin-name');
        adminNameElements.forEach(el => el.textContent = `${adminData.first_name || 'Admin'} ${adminData.middle_name || ''}`);
    }

    // Health Check Modal Logic
    const healthModal = document.getElementById('health-check-modal');
    const systemStatusCard = document.getElementById('system-status-card');
    const closeHealthModalBtns = document.querySelectorAll('.close-health-modal');
    const healthChecksList = document.getElementById('health-checks-list');
    const runHealthBtn = document.getElementById('run-health-checks-btn');
    let healthCheckInterval = null;

    const openDiagnosticsBtn = document.getElementById('btn-open-diagnostics');

    if (systemStatusCard) {
        systemStatusCard.addEventListener('click', (e) => {
            // Prevent double triggering if button is clicked
            if (e.target.closest('#btn-open-diagnostics')) return;

            if (healthModal) {
                healthModal.classList.add('show');
                runHealthChecks();
                // Start real-time monitoring (every 10 seconds)
                if (healthCheckInterval) clearInterval(healthCheckInterval);
                healthCheckInterval = setInterval(runHealthChecks, 10000);
            }
        });
    }

    if (openDiagnosticsBtn) {
        openDiagnosticsBtn.addEventListener('click', () => {
            if (healthModal) {
                healthModal.classList.add('show');
                runHealthChecks();
                if (healthCheckInterval) clearInterval(healthCheckInterval);
                healthCheckInterval = setInterval(runHealthChecks, 10000);
            }
        });
    }

    closeHealthModalBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (healthModal) healthModal.classList.remove('show');
            if (healthCheckInterval) {
                clearInterval(healthCheckInterval);
                healthCheckInterval = null;
            }
        });
    });

    async function runHealthChecks() {
        if (!healthChecksList) return;

        const endpoints = [
            { name: 'API Root', url: 'http://localhost:5000/', auth: false },
            { name: 'System Stats', url: `${API_BASE_URL}/system/stats`, auth: true },
            { name: 'System Config', url: `${API_BASE_URL}/system/config`, auth: true },
            { name: 'Activity Logs', url: `${API_BASE_URL}/system/logs`, auth: true },
            { name: 'User Service Directory', url: `${API_BASE_URL}/users`, auth: true }
        ];

        healthChecksList.innerHTML = '';
        const runBtn = document.getElementById('run-health-checks-btn');
        if (runBtn) {
            runBtn.disabled = true;
            runBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 1.1rem; animation: spin 2s linear infinite; vertical-align: middle; margin-right: 8px;">sync</span> Running Real-time Diagnostics...';
        }

        for (const ep of endpoints) {
            const item = document.createElement('div');
            item.className = 'health-item';
            item.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 12px; border-radius: 12px; background: #f8fafc; border: 1px solid var(--border); transition: all 0.2s ease;';
            item.innerHTML = `
                <div style="flex: 1;">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span class="material-symbols-outlined" style="font-size: 1.1rem; color: var(--text-muted);">link</span>
                        <div style="font-weight: 600; font-size: 0.9rem; color: var(--text-dark);">${ep.name}</div>
                        <span class="latency-tag" style="font-size: 0.7rem; font-weight: 500; color: var(--text-muted); background: #f1f5f9; padding: 2px 6px; border-radius: 4px; display: none;">- ms</span>
                    </div>
                    <div style="font-size: 0.7rem; color: var(--text-muted); font-family: monospace; margin-top: 2px; padding-left: 26px;">${ep.url.replace('http://localhost:5000', '') || '/'}</div>
                </div>
                <div class="status-badge" style="font-size: 0.75rem; font-weight: 700; padding: 6px 12px; border-radius: 8px; background: #e2e8f0; color: #64748b; white-space: nowrap;">
                    <span class="spinner-sm" style="width: 12px; height: 12px; border-width: 2px; margin-right: 6px; display: inline-block; vertical-align: middle;"></span>Pinging...
                </div>
            `;
            healthChecksList.appendChild(item);

            const startTime = performance.now();
            try {
                const response = ep.auth ? await authFetch(ep.url) : await fetch(ep.url);
                const endTime = performance.now();
                const latency = Math.round(endTime - startTime);

                const badge = item.querySelector('.status-badge');
                const latencyTag = item.querySelector('.latency-tag');

                if (latencyTag) {
                    latencyTag.textContent = `${latency} ms`;
                    latencyTag.style.display = 'inline-block';
                    if (latency > 500) latencyTag.style.color = '#f59e0b';
                    if (latency > 1000) latencyTag.style.color = '#ef4444';
                }

                if (response.ok) {
                    badge.innerHTML = '<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle; margin-right: 4px;">check_circle</span> Healthy';
                    badge.style.background = 'rgba(16, 185, 129, 0.1)';
                    badge.style.color = '#10b981';
                    item.style.borderColor = 'rgba(16, 185, 129, 0.2)';
                } else {
                    badge.innerHTML = `<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle; margin-right: 4px;">error</span> Error ${response.status}`;
                    badge.style.background = 'rgba(239, 68, 68, 0.1)';
                    badge.style.color = '#ef4444';
                    item.style.borderColor = 'rgba(239, 68, 68, 0.2)';
                }
            } catch (error) {
                const badge = item.querySelector('.status-badge');
                badge.innerHTML = '<span class="material-symbols-outlined" style="font-size: 1rem; vertical-align: middle; margin-right: 4px;">cloud_off</span> Offline';
                badge.style.background = 'rgba(239, 68, 68, 0.1)';
                badge.style.color = '#ef4444';
                item.style.borderColor = 'rgba(239, 68, 68, 0.2)';
            }
        }

        if (runBtn) {
            runBtn.disabled = false;
            runBtn.textContent = 'Run Diagnosis';
        }
    }

    if (runHealthBtn) {
        runHealthBtn.addEventListener('click', runHealthChecks);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // REPORTS PAGE
    // ─────────────────────────────────────────────────────────────────────────

    function initReportsPage() {
        if (!usersData || usersData.length === 0) {
            // Data not yet loaded — wait briefly and retry
            setTimeout(initReportsPage, 600);
            return;
        }

        renderReportSummaryStats();
        renderReportUsersTable(usersData);
        renderReportRoleBreakdown();
        renderReportStatusBreakdown();
        renderReportDeptTable();
        renderReportCourseAnalytics();
        populateReportDeptFilter();
        setupReportFiltersAndExports();
    }

    // ── Summary stat cards ───────────────────────────────────────────────────
    function renderReportSummaryStats() {
        const total = usersData.length;
        const active = usersData.filter(u => u.status === 'Active' || u.status === 'Online').length;
        const students = usersData.filter(u => u.role === 'Student').length;
        const instructors = usersData.filter(u => u.role === 'Instructor').length;

        const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
        set('rpt-total-users', total);
        set('rpt-active-users', active);
        set('rpt-students', students);
        set('rpt-instructors', instructors);
    }

    // ── Full user directory table ────────────────────────────────────────────
    function renderReportUsersTable(data) {
        const tbody = document.getElementById('report-users-table-body');
        const countEl = document.getElementById('report-user-count');
        if (!tbody) return;

        if (data.length === 0) {
            tbody.innerHTML = `<tr><td colspan="12" style="text-align:center;padding:40px;color:var(--text-muted);">No users match the current filters.</td></tr>`;
            if (countEl) countEl.textContent = '0 users';
            return;
        }

        tbody.innerHTML = data.map((u, i) => `
            <tr>
                <td class="text-muted" style="font-size:0.8rem;">${i + 1}</td>
                <td>
                    <div style="display:flex;align-items:center;gap:10px;">
                        <img src="https://ui-avatars.com/api/?name=${encodeURIComponent(u.name)}&background=dcfce7&color=166534&rounded=true&size=32" alt="" style="width:32px;height:32px;border-radius:50%;">
                        <span style="font-weight:500;">${u.name}</span>
                    </div>
                </td>
                <td class="text-muted" style="font-size:0.85rem;">${u.email}</td>
                <td><span class="badge ${u.roleClass}">${u.role}</span></td>
                <td class="text-muted" style="font-size:0.85rem;">${u.faculty !== '-' ? u.faculty : '<span style="color:#cbd5e1;">—</span>'}</td>
                <td class="text-muted" style="font-size:0.85rem;">${u.dept !== '-' ? u.dept : '<span style="color:#cbd5e1;">—</span>'}</td>
                <td class="text-muted" style="font-size:0.85rem;text-align:center;">${u.year !== '-' ? u.year : '—'}</td>
                <td class="text-muted" style="font-size:0.85rem;text-align:center;">${u.section !== '-' ? u.section : '—'}</td>
                <td class="text-muted" style="font-size:0.85rem;">${u.institutional_id || '<span style="color:#cbd5e1;">—</span>'}</td>
                <td class="text-muted" style="font-size:0.85rem;">${u.phone_number || '<span style="color:#cbd5e1;">—</span>'}</td>
                <td class="text-muted" style="font-size:0.85rem;">${u.recovery_email || '<span style="color:#cbd5e1;">—</span>'}</td>
                <td><span class="badge ${u.statusClass}">${u.status}</span></td>
            </tr>
        `).join('');

        if (countEl) countEl.textContent = `${data.length} user${data.length !== 1 ? 's' : ''}`;
    }

    // ── Role breakdown card ──────────────────────────────────────────────────
    function renderReportRoleBreakdown() {
        const container = document.getElementById('report-role-breakdown');
        if (!container) return;

        const roleColors = {
            Student: { bg: 'rgba(245,158,11,0.12)', color: '#b45309', bar: '#f59e0b' },
            Instructor: { bg: 'rgba(139,92,246,0.12)', color: '#6d28d9', bar: '#8b5cf6' },
            Admin: { bg: 'rgba(48,86,211,0.12)', color: '#1d4ed8', bar: '#3056d3' },
        };

        const groups = {};
        usersData.forEach(u => {
            const role = u.role;
            groups[role] = (groups[role] || 0) + 1;
        });

        const total = usersData.length || 1;
        const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);

        container.innerHTML = sorted.map(([role, count]) => {
            const pct = Math.round((count / total) * 100);
            const c = roleColors[role] || { bg: 'rgba(100,116,139,0.12)', color: '#475569', bar: '#64748b' };
            return `
                <div style="background:${c.bg};border-radius:12px;padding:14px 16px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <span style="font-weight:600;color:${c.color};font-size:0.9rem;">${role}</span>
                        <strong style="font-size:1rem;">${count} <span style="font-size:0.75rem;font-weight:400;color:var(--text-muted);">(${pct}%)</span></strong>
                    </div>
                    <div style="width:100%;height:8px;background:rgba(0,0,0,0.07);border-radius:4px;overflow:hidden;">
                        <div style="width:${pct}%;height:100%;background:${c.bar};border-radius:4px;transition:width 0.8s ease;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // ── Status breakdown card ────────────────────────────────────────────────
    function renderReportStatusBreakdown() {
        const container = document.getElementById('report-status-breakdown');
        if (!container) return;

        const statusColors = {
            Online: { bg: 'rgba(16,185,129,0.12)', color: '#065f46', bar: '#10b981' },
            Active: { bg: 'rgba(59,130,246,0.12)', color: '#1e40af', bar: '#3b82f6' },
            Pending: { bg: 'rgba(245,158,11,0.12)', color: '#92400e', bar: '#f59e0b' },
            Suspended: { bg: 'rgba(239,68,68,0.12)', color: '#991b1b', bar: '#ef4444' },
        };

        const groups = {};
        usersData.forEach(u => { groups[u.status] = (groups[u.status] || 0) + 1; });
        const total = usersData.length || 1;
        const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);

        container.innerHTML = sorted.map(([status, count]) => {
            const pct = Math.round((count / total) * 100);
            const c = statusColors[status] || { bg: 'rgba(100,116,139,0.12)', color: '#475569', bar: '#64748b' };
            return `
                <div style="background:${c.bg};border-radius:12px;padding:14px 16px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <span style="font-weight:600;color:${c.color};font-size:0.9rem;">${status}</span>
                        <strong style="font-size:1rem;">${count} <span style="font-size:0.75rem;font-weight:400;color:var(--text-muted);">(${pct}%)</span></strong>
                    </div>
                    <div style="width:100%;height:8px;background:rgba(0,0,0,0.07);border-radius:4px;overflow:hidden;">
                        <div style="width:${pct}%;height:100%;background:${c.bar};border-radius:4px;transition:width 0.8s ease;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // ── Department breakdown table ───────────────────────────────────────────
    function renderReportDeptTable() {
        const tbody = document.getElementById('report-dept-table-body');
        if (!tbody) return;

        const totalUsers = usersData.length || 1;

        // aggregate per-dept
        const deptMap = {};
        usersData.forEach(u => {
            const dept = u.dept && u.dept !== '-' ? u.dept : '(No Department)';
            if (!deptMap[dept]) deptMap[dept] = { faculty: u.faculty !== '-' ? u.faculty : '—', students: 0, instructors: 0, others: 0 };
            if (u.role === 'Student') deptMap[dept].students++;
            else if (u.role === 'Instructor') deptMap[dept].instructors++;
            else deptMap[dept].others++;
        });

        const sorted = Object.entries(deptMap).sort((a, b) => (b[1].students + b[1].instructors) - (a[1].students + a[1].instructors));

        tbody.innerHTML = sorted.map(([dept, d], i) => {
            const total = d.students + d.instructors + d.others;
            const pct = Math.round((total / totalUsers) * 100);
            return `
                <tr>
                    <td class="text-muted" style="font-size:0.8rem;">${i + 1}</td>
                    <td><strong>${dept}</strong></td>
                    <td class="text-muted" style="font-size:0.85rem;">${d.faculty}</td>
                    <td style="text-align:center;"><span class="badge" style="background:rgba(245,158,11,0.1);color:#b45309;">${d.students}</span></td>
                    <td style="text-align:center;"><span class="badge" style="background:rgba(139,92,246,0.1);color:#6d28d9;">${d.instructors}</span></td>
                    <td style="text-align:center;font-weight:600;">${total}</td>
                    <td style="min-width:120px;">
                        <div style="display:flex;align-items:center;gap:8px;">
                            <div style="flex:1;height:8px;background:#e2e8f0;border-radius:4px;overflow:hidden;">
                                <div style="width:${pct}%;height:100%;background:var(--primary);border-radius:4px;transition:width 0.8s ease;"></div>
                            </div>
                            <span style="font-size:0.75rem;color:var(--text-muted);min-width:30px;">${pct}%</span>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    // ── Course analytics bars ────────────────────────────────────────────────
    function renderReportCourseAnalytics() {
        // Compute "active this week" from logs
        const now = new Date();
        const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
        const activeThisWeek = new Set();
        if (Array.isArray(allLogsData)) {
            allLogsData.forEach(log => {
                if (new Date(log.created_at) >= weekStart && log.user_id) {
                    activeThisWeek.add(log.user_id);
                }
            });
        }

        const totalUsers = usersData.length || 1;
        const activeWeekPct = Math.min(Math.round((activeThisWeek.size / totalUsers) * 100), 100);
        const completionPct = 72; // static analytic placeholder (no enrollment data)

        const setBar = (barId, textId, pct, label) => {
            const bar = document.getElementById(barId);
            const text = document.getElementById(textId);
            if (bar) bar.style.width = pct + '%';
            if (text) text.textContent = pct + '%';
        };

        setBar('report-completion-bar', 'report-completion-text', completionPct, 'completion');
        setBar('report-active-users-bar', 'report-active-users-text', activeWeekPct, 'active-week');
    }

    // ── Populate dept filter on report table ─────────────────────────────────
    function populateReportDeptFilter() {
        const sel = document.getElementById('report-dept-filter');
        if (!sel) return;
        sel.innerHTML = '<option value="all">All Departments</option>';
        const depts = [...new Set(usersData.map(u => u.dept).filter(d => d && d !== '-'))].sort();
        depts.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            sel.appendChild(opt);
        });
    }

    // ── Live filters on the report table ────────────────────────────────────
    let _reportFiltersAttached = false;
    function setupReportFiltersAndExports() {
        if (_reportFiltersAttached) return;
        _reportFiltersAttached = true;

        const searchEl = document.getElementById('report-user-search');
        const roleEl = document.getElementById('report-role-filter');
        const statusEl = document.getElementById('report-status-filter');
        const deptEl = document.getElementById('report-dept-filter');

        function applyReportFilters() {
            const q = (searchEl ? searchEl.value.toLowerCase() : '');
            const role = roleEl ? roleEl.value : 'all';
            const status = statusEl ? statusEl.value : 'all';
            const dept = deptEl ? deptEl.value : 'all';

            const filtered = usersData.filter(u => {
                const matchSearch = !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.institutional_id || '').toLowerCase().includes(q);
                const matchRole = role === 'all' || u.role === role;
                const matchStatus = status === 'all' || u.status === status;
                const matchDept = dept === 'all' || u.dept === dept;
                return matchSearch && matchRole && matchStatus && matchDept;
            });
            renderReportUsersTable(filtered);
        }

        [searchEl, roleEl, statusEl, deptEl].forEach(el => {
            if (el) el.addEventListener('input', applyReportFilters);
            if (el && el.tagName === 'SELECT') el.addEventListener('change', applyReportFilters);
        });

        // ── CSV export helper ────────────────────────────────────────────────
        function downloadCSV(rows, headers, filename) {
            if (rows.length === 0) { alert('No data to export.'); return; }
            const csvRows = [headers.join(','), ...rows.map(r => r.map(v => `"${String(v || '').replace(/"/g, '""')}"`).join(','))];
            const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = filename; a.style.display = 'none';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }

        function userToRow(u) {
            return [u.name, u.email, u.role, u.faculty, u.dept, u.year, u.section, u.institutional_id, u.phone_number, u.recovery_email, u.status];
        }
        const userHeaders = ['Full Name', 'Email', 'Role', 'Faculty', 'Department', 'Year', 'Section', 'Institutional ID', 'Phone', 'Recovery Email', 'Status'];

        const attach = (id, fn) => {
            const btn = document.getElementById(id);
            if (btn) btn.addEventListener('click', fn);
        };

        attach('export-all-users-btn', () => {
            downloadCSV(usersData.map(userToRow), userHeaders, `ELMS_All_Users_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-students-btn', () => {
            const data = usersData.filter(u => u.role === 'Student');
            downloadCSV(data.map(userToRow), userHeaders, `ELMS_Students_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-instructors-btn', () => {
            const data = usersData.filter(u => u.role === 'Instructor');
            downloadCSV(data.map(userToRow), userHeaders, `ELMS_Instructors_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-pending-users-btn', () => {
            const data = usersData.filter(u => u.status === 'Pending');
            downloadCSV(data.map(userToRow), userHeaders, `ELMS_Pending_Users_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-suspended-users-btn', () => {
            const data = usersData.filter(u => u.status === 'Suspended');
            downloadCSV(data.map(userToRow), userHeaders, `ELMS_Suspended_Users_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-dept-report-btn', () => {
            const deptMap = {};
            usersData.forEach(u => {
                const dept = u.dept && u.dept !== '-' ? u.dept : '(No Department)';
                if (!deptMap[dept]) deptMap[dept] = { faculty: u.faculty !== '-' ? u.faculty : '', students: 0, instructors: 0, others: 0 };
                if (u.role === 'Student') deptMap[dept].students++;
                else if (u.role === 'Instructor') deptMap[dept].instructors++;
                else deptMap[dept].others++;
            });
            const rows = Object.entries(deptMap).map(([dept, d]) => [dept, d.faculty, d.students, d.instructors, d.others, d.students + d.instructors + d.others]);
            downloadCSV(rows, ['Department', 'Faculty', 'Students', 'Instructors', 'Other', 'Total'], `ELMS_Department_Report_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        attach('export-user-activity-btn', () => {
            if (!allLogsData || allLogsData.length === 0) { alert('No activity log data loaded yet.'); return; }
            const rows = allLogsData.map(l => [new Date(l.created_at).toLocaleString(), l.email || 'system', l.action, l.ip_address || 'N/A', l.entity_type || 'system']);
            downloadCSV(rows, ['Timestamp', 'User/Email', 'Action', 'IP Address', 'Entity'], `ELMS_Activity_Logs_${new Date().toISOString().slice(0, 10)}.csv`);
        });

    }

    // ─── Import Users Modal Logic ────────────────────────────────────────────────
    (function () {
        const modal = document.getElementById('import-users-modal');
        const openBtn = document.getElementById('import-users-btn');
        const closeBtn = document.getElementById('close-import-users-modal');
        const cancelBtn = document.getElementById('import-cancel-btn');
        const submitBtn = document.getElementById('import-submit-btn');
        const dropZone = document.getElementById('import-drop-zone');
        const browseBtn = document.getElementById('import-browse-btn');
        const fileInput = document.getElementById('import-file-input');
        const fileInfo = document.getElementById('import-file-info');
        const fileName = document.getElementById('import-file-name');
        const fileSize = document.getElementById('import-file-size');
        const removeFile = document.getElementById('import-file-remove');
        const errorArea = document.getElementById('import-error-area');
        const errorList = document.getElementById('import-error-list');

        if (!modal || !openBtn) return;

        let selectedFile = null;

        const deptMappingSelect = document.getElementById('import-mapping-dept');
        const deptSearchWrapper = document.getElementById('import-dept-search-wrapper');
        const deptSearchSelect = document.getElementById('import-dept-search-select');

        if (deptMappingSelect) {
            deptMappingSelect.addEventListener('change', function () {
                if (this.value === 'SEARCH') {
                    deptSearchWrapper.style.display = 'block';
                    // Populate if empty
                    if (deptSearchSelect.options.length <= 1 && allDepartments.length > 0) {
                        deptSearchSelect.innerHTML = '<option value="">Search department...</option>';
                        allDepartments.forEach(d => {
                            const opt = document.createElement('option');
                            opt.value = d.id;
                            opt.textContent = d.name;
                            deptSearchSelect.appendChild(opt);
                        });
                        if (typeof setupSearchableSelect === 'function') {
                            setupSearchableSelect('import-dept-search-container');
                        }
                    }
                } else {
                    deptSearchWrapper.style.display = 'none';
                }
            });
        }

        function openModal() {
            modal.style.display = 'flex';
            resetModal();
        }

        function closeModal() {
            modal.style.display = 'none';
            resetModal();
        }

        function resetModal() {
            selectedFile = null;
            if (fileInput) fileInput.value = '';
            if (fileInfo) { fileInfo.style.display = 'none'; }
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size: 1rem;">upload</span> Import Users';
            }
            if (errorArea) errorArea.style.display = 'none';
            if (errorList) errorList.innerHTML = '';
            if (dropZone) {
                dropZone.style.borderColor = 'var(--border)';
                dropZone.style.background = '#f8fafc';
            }
            // Reset mapping fields
            ['inst-id', 'email', 'role', 'dept', 'section', 'year', 'semester'].forEach(field => {
                const el = document.getElementById(`import-mapping-${field}`);
                if (el) el.value = '';
            });
            if (deptSearchWrapper) deptSearchWrapper.style.display = 'none';
        }

        function showImportErrors(message, errors = []) {
            if (!errorArea) return;
            errorArea.style.display = 'block';
            errorList.innerHTML = '';
            if (message) {
                const li = document.createElement('li');
                li.style.fontWeight = '600';
                li.textContent = message;
                errorList.appendChild(li);
            }
            errors.forEach(err => {
                const li = document.createElement('li');
                li.textContent = `Line ${err.line}: ${err.error}`;
                errorList.appendChild(li);
            });
        }

        function setFile(file) {
            if (!file) return;

            // Basic extension check
            const ext = file.name.split('.').pop().toLowerCase();
            if (!['csv', 'xlsx', 'xls'].includes(ext)) {
                showImportErrors('Incompatible file format. Please upload a .csv or .xlsx file.');
                resetModal();
                return;
            }

            if (errorArea) errorArea.style.display = 'none';
            selectedFile = file;
            if (fileName) fileName.textContent = file.name;
            if (fileSize) fileSize.textContent = (file.size / 1024).toFixed(1) + ' KB';
            if (fileInfo) { fileInfo.style.display = 'flex'; }
            if (submitBtn) submitBtn.disabled = false;
            if (dropZone) {
                dropZone.style.borderColor = 'var(--primary)';
                dropZone.style.background = 'rgba(48, 86, 211, 0.04)';
            }
        }

        openBtn.addEventListener('click', openModal);
        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (cancelBtn) cancelBtn.addEventListener('click', closeModal);

        // Close on backdrop click
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeModal();
        });

        // Browse button triggers file input
        if (browseBtn && fileInput) {
            browseBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                fileInput.click();
            });
        }

        if (fileInput) {
            fileInput.addEventListener('change', function () {
                if (fileInput.files && fileInput.files[0]) setFile(fileInput.files[0]);
            });
        }

        // Drop zone click (exclude browse button)
        if (dropZone) {
            dropZone.addEventListener('click', function (e) {
                if (e.target === browseBtn || browseBtn.contains(e.target)) return;
                fileInput.click();
            });

            ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev => {
                dropZone.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); });
            });

            ['dragenter', 'dragover'].forEach(ev => {
                dropZone.addEventListener(ev, () => {
                    dropZone.style.borderColor = 'var(--primary)';
                    dropZone.style.background = 'rgba(48, 86, 211, 0.06)';
                });
            });

            ['dragleave'].forEach(ev => {
                dropZone.addEventListener(ev, () => {
                    if (!selectedFile) {
                        dropZone.style.borderColor = 'var(--border)';
                        dropZone.style.background = '#f8fafc';
                    }
                });
            });

            dropZone.addEventListener('drop', function (e) {
                const file = e.dataTransfer.files[0];
                if (file) setFile(file);
            });
        }

        // Remove selected file
        if (removeFile) {
            removeFile.addEventListener('click', function (e) {
                e.stopPropagation();
                resetModal();
            });
        }

        // Submit
        if (submitBtn) {
            submitBtn.addEventListener('click', async function () {
                if (!selectedFile) return;

                const originalHtml = submitBtn.innerHTML;
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<span class="material-symbols-outlined" style="font-size:1rem;animation:spin 1.5s linear infinite;">sync</span> Importing...';
                if (errorArea) errorArea.style.display = 'none';

                try {
                    const formData = new FormData();
                    formData.append('file', selectedFile);

                    // Collect mapping preferences
                    ['inst-id', 'email', 'role', 'dept', 'section', 'year', 'semester'].forEach(field => {
                        let val = '';
                        const el = document.getElementById(`import-mapping-${field}`);
                        if (el) {
                            val = el.value;
                            if (field === 'dept' && val === 'SEARCH') {
                                const searchEl = document.getElementById('import-dept-search-select');
                                val = searchEl ? searchEl.value : '';
                            }
                        }
                        if (val) {
                            formData.append(field.replace('-', '_'), val);
                        }
                    });

                    // Defaults as requested
                    formData.append('default_title', '[null]');
                    formData.append('default_status', 'pending');

                    const response = await authFetch(`${API_BASE_URL}/users/import`, {
                        method: 'POST',
                        body: formData
                    });

                    const result = await response.json();

                    if (result.success) {
                        if (result.errors && result.errors.length > 0) {
                            showImportErrors(`${result.count} users imported with some issues:`, result.errors);
                            fetchUsers();
                            updateDashboardStats();
                            submitBtn.disabled = false;
                            submitBtn.innerHTML = originalHtml;
                        } else {
                            closeModal();
                            fetchUsers();
                            updateDashboardStats();
                            const count = result.imported || result.count || '?';
                            alert(`✓ Successfully imported ${count} user(s).`);
                        }
                    } else {
                        showImportErrors('Import failed: ' + (result.message || 'Unknown error'));
                        submitBtn.disabled = false;
                        submitBtn.innerHTML = originalHtml;
                    }
                } catch (err) {
                    console.error('Import error:', err);
                    showImportErrors('Network error or server failed: ' + err.message);
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = originalHtml;
                }
            });
        }
    })();
    // ─── End Import Users Modal Logic ────────────────────────────────────────────

});
