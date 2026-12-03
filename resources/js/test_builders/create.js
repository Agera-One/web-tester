window.skenarioBuilder = function (config) {
    let uid = 0;
    let flowEditor = null;
    let flowApplying = false;
    let flowPositions = {};
    let flowUidToNode = {};
    let flowNodeToUid = {};
    let drawflowLoader = null;

    const DRAWFLOW_JS = 'https://cdn.jsdelivr.net/npm/drawflow@0.0.60/dist/drawflow.min.js';
    const FLOW_STEP_GAP = 230;

    function ensureDrawflow() {
        if (window.Drawflow) return Promise.resolve(window.Drawflow);

        if (drawflowLoader) return drawflowLoader;

        drawflowLoader = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = DRAWFLOW_JS;
            script.async = true;
            script.dataset.drawflowLoader = 'true';
            script.onload = () => window.Drawflow
                ? resolve(window.Drawflow)
                : reject(new Error('Library Drawflow tidak tersedia.'));
            script.onerror = () => reject(new Error('Gagal memuat library Drawflow. Periksa koneksi internet lalu muat ulang halaman.'));
            document.head.appendChild(script);
        }).catch((error) => {
            drawflowLoader = null;
            throw error;
        });

        return drawflowLoader;
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
        }[character]));
    }

    function inputConnections(node) {
        return node?.inputs?.input_1?.connections || [];
    }

    function outputConnections(node) {
        return node?.outputs?.output_1?.connections || [];
    }

    return {
        actions: config.actions,
        name: config.name || '',
        fileName: config.fileName || '',
        tagText: config.tags.join(' '),
        steps: config.steps.map((step) => ({ ...step, uid: ++uid })),

        dragReady: null,
        dragUid: null,
        overUid: null,

        mode: 'list',
        flowReady: false,
        flowError: '',

        previewOpen: false,
        previewLoading: false,
        previewCode: '',
        previewError: '',

        init() {
            const root = this.$root;
            document.addEventListener('turbo:before-cache', () => {
                root.querySelectorAll('[data-generated]').forEach((el) => el.remove());

                const canvas = root.querySelector('[data-flow-canvas]');
                if (canvas) canvas.innerHTML = '';

                flowEditor = null;
                flowPositions = {};
                flowUidToNode = {};
                flowNodeToUid = {};
                this.flowReady = false;
            }, { once: true });
        },

        get fullFileName() {
            if (!this.fileName || this.fileName.endsWith('.spec.ts')) return this.fileName;
            return this.fileName + '.spec.ts';
        },

        get stepsJson() {
            return JSON.stringify(this.steps.map(({ uid, ...step }) => step));
        },

        get tagError() {
            return /^\s*(@[^@\s'\\]+\s*)*$/.test(this.tagText)
                ? ''
                : 'Tag tidak valid. Awali setiap tag dengan @, contoh: @smoke @purchasing';
        },

        get tags() {
            return [...new Set(this.tagText.match(/@[^@\s]+/g) || [])];
        },

        fieldsOf(action) {
            return Object.entries(this.actions[action]?.fields || {})
                .map(([key, label]) => ({ key, label }));
        },

        changeAction(step, action) {
            Object.keys(step)
                .filter((key) => key !== 'uid' && key !== 'action')
                .forEach((key) => delete step[key]);
            step.action = action;
            this.fieldsOf(action).forEach((field) => (step[field.key] = ''));
        },

        addStep() {
            const step = { uid: ++uid, action: 'clickButton', text: '' };
            this.steps.push(step);
        },

        removeStep(index) {
            if (this.steps.length > 1) this.steps.splice(index, 1);
        },

        move(from, to) {
            if (from < 0 || to < 0 || to >= this.steps.length || from === to) return;
            const [step] = this.steps.splice(from, 1);
            this.steps.splice(to, 0, step);
        },

        moveByKey(index, offset) {
            const id = this.steps[index].uid;
            this.move(index, index + offset);
            this.$nextTick(() => this.$root.querySelector(`[data-handle="${id}"]`)?.focus());
        },

        dragStart(event, step) {
            this.dragUid = step.uid;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(step.uid));
        },

        drop(index) {
            this.move(this.steps.findIndex((s) => s.uid === this.dragUid), index);
            this.dragEnd();
        },

        dragEnd() {
            this.dragReady = this.dragUid = this.overUid = null;
        },

        handleSubmit(event) {
            if (this.mode === 'flow' && !this.commitFlowOrder()) {
                event.preventDefault();
                this.$nextTick(() => this.$refs.flowError?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
                return;
            }

            const input = event.target.querySelector('input[name="steps"]');
            if (input) input.value = this.stepsJson;
        },

        async preview() {
            if (this.mode === 'flow' && !this.commitFlowOrder()) {
                this.previewOpen = true;
                this.previewLoading = false;
                this.previewCode = '';
                this.previewError = this.flowError || 'Alur diagram belum valid.';
                return;
            }

            this.previewOpen = true;
            this.previewLoading = true;
            this.previewCode = '';
            this.previewError = '';

            if (this.tagError) {
                this.previewError = this.tagError;
                this.previewLoading = false;
                return;
            }

            try {
                const response = await fetch(config.previewUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'X-CSRF-TOKEN': config.csrf,
                    },
                    body: JSON.stringify({
                        name: this.name,
                        file_name: this.fullFileName,
                        tags: this.tags.join(' '),
                        steps: this.stepsJson,
                    }),
                });

                const data = await response.json();

                if (!response.ok) {
                    this.previewError = data.errors
                        ? Object.values(data.errors).flat().join('\n')
                        : (data.message || 'Gagal membuat kode.');
                    return;
                }

                this.previewCode = data.code;
            } catch (error) {
                this.previewError = 'Tidak bisa menghubungi server. Muat ulang halaman lalu coba lagi.';
            } finally {
                this.previewLoading = false;
            }
        },

        /* ------------------------------------------------------------------ *
         * Diagram Flow (Drawflow)
         * ------------------------------------------------------------------ */

        async setMode(mode) {
            if (mode === this.mode) return;

            if (mode === 'list') {
                // Tetap izinkan pindah mode meski alur belum valid. Pesan error
                // dibiarkan terlihat di atas daftar agar pengguna bisa memperbaikinya.
                if (flowEditor) this.commitFlowOrder();

                this.mode = 'list';
                if (!flowEditor) this.flowError = '';
                return;
            }

            this.mode = 'flow';
            this.flowError = '';

            await this.$nextTick();

            if (!await this.initFlow()) {
                this.mode = 'list';
                return;
            }

            this.renderFlow(false);
        },

        async initFlow() {
            if (flowEditor) return true;

            try {
                await ensureDrawflow();
            } catch (error) {
                this.flowError = error.message;
                return false;
            }

            await this.$nextTick();

            const container = this.$refs.flowCanvas;
            if (!container) {
                this.flowError = 'Kanvas diagram belum siap. Muat ulang halaman lalu coba lagi.';
                return false;
            }

            // Drawflow dapat meninggalkan DOM lama saat halaman dipulihkan Turbo.
            // Selalu buat elemen kanvas baru agar listener lama ikut terbuang.
            container.innerHTML = '';

            const surface = document.createElement('div');
            surface.className = 'sk-flow-surface';
            container.appendChild(surface);

            flowEditor = new window.Drawflow(surface);
            flowEditor.reroute = true;
            flowEditor.editor_mode = 'edit';
            flowEditor.start();

            flowEditor.on('connectionCreated', (connection) => this.onFlowConnectionCreated(connection));
            flowEditor.on('connectionRemoved', () => {
                if (!flowApplying) this.refreshFlowValidation();
            });
            flowEditor.on('nodeMoved', (id) => this.captureFlowNodePosition(id));
            flowEditor.on('nodeRemoved', (id) => this.onFlowNodeRemoved(id));

            this.flowReady = true;

            return true;
        },

        renderFlow(preserveGraphOrder = false) {
            if (!flowEditor) return;

            if (preserveGraphOrder) this.commitFlowOrder();

            this.captureFlowPositions();

            const liveUids = new Set(this.steps.map((step) => step.uid));
            Object.keys(flowPositions).forEach((stepUid) => {
                if (!liveUids.has(Number(stepUid))) delete flowPositions[stepUid];
            });

            const maxY = Object.values(flowPositions)
                .reduce((highest, position) => Math.max(highest, Number(position?.y) || 0), -FLOW_STEP_GAP);
            let nextY = Math.max(maxY + FLOW_STEP_GAP, 92);

            const data = {};
            const nodeIds = [];

            this.steps.forEach((step, index) => {
                const nodeId = String(index + 1);
                const position = flowPositions[step.uid] || { x: 60, y: nextY };

                if (!flowPositions[step.uid]) {
                    flowPositions[step.uid] = position;
                    nextY += FLOW_STEP_GAP;
                }

                nodeIds.push(nodeId);

                data[nodeId] = {
                    id: nodeId,
                    name: 'step',
                    data: { uid: step.uid },
                    class: 'sk-flow-df-node',
                    html: this.flowNodeHtml(step, index),
                    typenode: false,
                    inputs: { input_1: { connections: [] } },
                    outputs: { output_1: { connections: [] } },
                    pos_x: position.x,
                    pos_y: position.y,
                };
            });

            for (let index = 0; index < nodeIds.length - 1; index++) {
                data[nodeIds[index]].outputs.output_1.connections.push({
                    node: nodeIds[index + 1],
                    output: 'output_1',
                });
                data[nodeIds[index + 1]].inputs.input_1.connections.push({
                    node: nodeIds[index],
                    input: 'output_1',
                });
            }

            flowApplying = true;
            flowEditor.import({ drawflow: { Home: { data } } });
            flowApplying = false;

            this.rebuildFlowMaps();
            this.refreshFlowValidation();
        },

        flowNodeHtml(step, index) {
            const fields = this.fieldsOf(step.action);

            const options = Object.entries(this.actions)
                .map(([key, item]) => `<option value="${escapeHtml(key)}"${key === step.action ? ' selected' : ''}>${escapeHtml(item.label)}</option>`)
                .join('');

            let body = '<p class="sk-flow-empty">Tidak perlu isian tambahan.</p>';

            if (step.action === 'login') {
                body = '<div class="sk-flow-login"><span class="sk-flow-badge">Otomatis pakai akun Environment</span></div>';
            } else if (fields.length) {
                body = `<div class="sk-flow-fields${fields.length > 1 ? ' sk-flow-two' : ''}">${
                    fields.map((field) => {
                        const label = field.label.split(' (')[0];
                        const placeholder = field.label.match(/\((.*)\)/)?.[1] || '';
                        const type = field.key === 'seconds' ? 'number' : 'text';
                        const min = field.key === 'seconds' ? ' min="1"' : '';

                        return `<label class="sk-flow-field">
                            <span>${escapeHtml(label)}</span>
                            <input type="${type}"${min} required data-flow-field="${escapeHtml(field.key)}"
                                   value="${escapeHtml(step[field.key] ?? '')}"
                                   placeholder="${escapeHtml(placeholder)}"
                                   class="sk-flow-input"
                                   onpointerdown="event.stopPropagation()" onmousedown="event.stopPropagation()"
                                   onkeydown="event.stopPropagation()">
                        </label>`;
                    }).join('')
                }</div>`;
            }

            return `<div class="sk-flow-node" data-flow-node data-flow-uid="${step.uid}">
                <div class="sk-flow-head">
                    <span class="sk-flow-number" data-flow-number>#${index + 1}</span>
                    <select data-flow-action class="sk-flow-select" aria-label="Aksi langkah ${index + 1}"
                            onpointerdown="event.stopPropagation()" onmousedown="event.stopPropagation()"
                            onkeydown="event.stopPropagation()">
                        ${options}
                    </select>
                    <button type="button" data-flow-delete class="sk-flow-delete" aria-label="Hapus langkah ${index + 1}"
                            title="Hapus langkah"
                            onpointerdown="event.stopPropagation()" onmousedown="event.stopPropagation()"
                            onkeydown="event.stopPropagation()">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 002 2h8a2 2 0 002-2l1-12M9 7V4h6v3" />
                        </svg>
                    </button>
                </div>
                <div class="sk-flow-body">${body}</div>
            </div>`;
        },

        rebuildFlowMaps() {
            flowUidToNode = {};
            flowNodeToUid = {};

            const nodes = flowEditor?.drawflow?.drawflow?.[flowEditor.module]?.data || {};

            Object.entries(nodes).forEach(([id, node]) => {
                const stepUid = node?.data?.uid;
                if (stepUid === undefined || stepUid === null) return;

                flowNodeToUid[id] = stepUid;
                flowUidToNode[stepUid] = id;
            });
        },

        captureFlowPositions() {
            const nodes = flowEditor?.drawflow?.drawflow?.[flowEditor.module]?.data || {};

            Object.entries(nodes).forEach(([id, node]) => {
                const stepUid = flowNodeToUid[id] ?? node?.data?.uid;
                if (stepUid === undefined || stepUid === null) return;

                flowPositions[stepUid] = {
                    x: Number(node.pos_x) || 0,
                    y: Number(node.pos_y) || 0,
                };
            });
        },

        captureFlowNodePosition(id) {
            const key = String(id);
            const node = flowEditor?.getNodeFromId(key);
            if (!node) return;

            const stepUid = flowNodeToUid[key] ?? node?.data?.uid;
            if (stepUid === undefined || stepUid === null) return;

            flowPositions[stepUid] = {
                x: Number(node.pos_x) || 0,
                y: Number(node.pos_y) || 0,
            };
        },

        readFlowOrder() {
            const nodes = flowEditor?.drawflow?.drawflow?.[flowEditor.module]?.data || {};
            const ids = Object.keys(nodes);

            if (!ids.length) {
                return { order: [], error: 'Kanvas masih kosong. Tambahkan minimal satu langkah.' };
            }

            for (const id of ids) {
                if (inputConnections(nodes[id]).length > 1) {
                    return { order: [], error: 'Satu langkah hanya boleh memiliki satu panah masuk. Hapus koneksi ganda lalu coba lagi.' };
                }

                if (outputConnections(nodes[id]).length > 1) {
                    return { order: [], error: 'Satu langkah hanya boleh memiliki satu panah keluar.' };
                }
            }

            const starts = ids.filter((id) => inputConnections(nodes[id]).length === 0);

            if (!starts.length) {
                return { order: [], error: 'Alur membentuk lingkaran (loop). Susun langkah menjadi satu jalur lurus tanpa kembali ke langkah sebelumnya.' };
            }

            if (starts.length > 1) {
                return { order: [], error: 'Ada lebih dari satu langkah awal. Sambungkan semua kotak menjadi satu alur lurus dari atas ke bawah.' };
            }

            const order = [];
            const visited = new Set();
            let current = starts[0];

            while (current !== undefined && current !== null) {
                if (visited.has(current)) {
                    return { order: [], error: 'Alur membentuk lingkaran (loop). Periksa kembali panah antar langkah.' };
                }

                visited.add(current);

                const node = nodes[current];
                if (!node) break;

                const stepUid = node?.data?.uid;
                if (stepUid === undefined || stepUid === null) {
                    return { order: [], error: 'Ada kotak langkah yang datanya tidak lengkap. Hapus lalu buat ulang langkah tersebut.' };
                }

                order.push(stepUid);

                const outputs = outputConnections(node);
                if (!outputs.length) break;

                current = String(outputs[0].node);
            }

            if (order.length !== ids.length) {
                return { order, error: 'Ada langkah yang tidak tersambung ke alur utama. Tarik panah dari langkah sebelumnya ke langkah tersebut, atau hapus langkah yang terpisah.' };
            }

            return { order, error: '' };
        },

        refreshFlowValidation() {
            const result = this.readFlowOrder();
            this.flowError = result.error;
            this.applyFlowNumbers(result.error ? [] : result.order);
            return result;
        },

        applyFlowNumbers(order) {
            const positions = new Map();
            order.forEach((stepUid, index) => positions.set(String(stepUid), index + 1));

            const container = this.$refs.flowCanvas;
            if (!container) return;

            container.querySelectorAll('.drawflow-node').forEach((element) => {
                const id = element.id.replace(/^node-/, '');
                const stepUid = flowNodeToUid[id];
                const number = element.querySelector('[data-flow-number]');
                if (!number) return;

                number.textContent = stepUid !== undefined && positions.has(String(stepUid))
                    ? `#${positions.get(String(stepUid))}`
                    : '#—';
            });
        },

        commitFlowOrder() {
            if (!flowEditor) return true;

            const result = this.readFlowOrder();

            if (result.error) {
                this.flowError = result.error;
                this.applyFlowNumbers([]);
                return false;
            }

            const remaining = new Map(this.steps.map((step) => [step.uid, step]));
            const ordered = [];

            for (const stepUid of result.order) {
                const step = remaining.get(stepUid);

                if (!step) {
                    this.flowError = 'Data langkah tidak sinkron dengan diagram. Muat ulang halaman lalu coba lagi.';
                    return false;
                }

                ordered.push(step);
                remaining.delete(stepUid);
            }

            if (remaining.size) {
                this.flowError = 'Ada langkah yang tidak tersambung ke alur utama.';
                return false;
            }

            this.steps = ordered;
            this.flowError = '';
            this.applyFlowNumbers(result.order);

            return true;
        },

        onFlowConnectionCreated(connection) {
            if (flowApplying) return;

            const outputClass = connection.output_class || 'output_1';
            const inputClass = connection.input_class || 'input_1';
            const from = String(connection.output_id);
            const to = String(connection.input_id);

            if (from === to) {
                flowApplying = true;
                flowEditor.removeSingleConnection(from, to, outputClass, inputClass);
                flowApplying = false;
                this.flowError = 'Langkah tidak boleh terhubung ke dirinya sendiri.';
                this.applyFlowNumbers([]);
                return;
            }

            const fromNode = flowEditor.getNodeFromId(from);
            const toNode = flowEditor.getNodeFromId(to);

            const extraOutput = (fromNode?.outputs?.[outputClass]?.connections || [])
                .find((item) => String(item.node) !== to);
            const extraInput = (toNode?.inputs?.[inputClass]?.connections || [])
                .find((item) => String(item.node) !== from);

            if (extraOutput || extraInput) {
                // Satu port hanya boleh punya satu koneksi agar alur tetap linear.
                flowApplying = true;

                if (extraInput) {
                    flowEditor.removeSingleConnection(extraInput.node, to, outputClass, inputClass);
                }

                if (extraOutput) {
                    flowEditor.removeSingleConnection(from, extraOutput.node, outputClass, inputClass);
                }

                flowApplying = false;
            }

            this.refreshFlowValidation();
        },

        onFlowNodeRemoved(id) {
            if (flowApplying) return;

            const key = String(id);
            const stepUid = flowNodeToUid[key];

            delete flowNodeToUid[key];
            if (stepUid !== undefined) delete flowUidToNode[stepUid];

            if (stepUid === undefined) return;

            const index = this.steps.findIndex((step) => step.uid === stepUid);
            if (index === -1) return;

            if (this.steps.length <= 1) {
                this.flowError = 'Minimal satu langkah harus tetap ada di skenario.';
                this.$nextTick(() => this.renderFlow(false));
                return;
            }

            this.steps.splice(index, 1);
            delete flowPositions[stepUid];
            this.flowError = '';

            this.$nextTick(() => this.renderFlow());
        },

        handleFlowInput(event) {
            const input = event.target.closest?.('[data-flow-field]');
            if (!input) return;

            const host = input.closest('[data-flow-node]');
            if (!host) return;

            const step = this.steps.find((item) => String(item.uid) === String(host.dataset.flowUid));
            if (!step) return;

            step[input.dataset.flowField] = input.value;
        },

        handleFlowChange(event) {
            const action = event.target.closest?.('[data-flow-action]');

            if (action) {
                const host = action.closest('[data-flow-node]');
                const step = host
                    ? this.steps.find((item) => String(item.uid) === String(host.dataset.flowUid))
                    : null;

                if (!step || step.action === action.value) return;

                this.changeAction(step, action.value);
                this.renderFlow(true);
                return;
            }

            this.handleFlowInput(event);
        },

        handleFlowClick(event) {
            const button = event.target.closest?.('[data-flow-delete]');
            if (!button) return;

            const host = button.closest('[data-flow-node]');
            if (!host) return;

            const stepUid = Number(host.dataset.flowUid);
            const index = this.steps.findIndex((step) => step.uid === stepUid);
            if (index === -1) return;

            if (this.steps.length <= 1) {
                this.flowError = 'Minimal satu langkah harus tetap ada di skenario.';
                return;
            }

            this.commitFlowOrder();
            const targetIndex = this.steps.findIndex((step) => step.uid === stepUid);
            if (targetIndex === -1) return;

            this.steps.splice(targetIndex, 1);
            delete flowPositions[stepUid];
            this.flowError = '';
            this.renderFlow(false);
        },

        addFlowStep() {
            this.commitFlowOrder();

            const step = { uid: ++uid, action: 'clickButton', text: '' };
            this.steps.push(step);
            this.flowError = '';

            // renderFlow menyambungkan node baru ke node terakhir secara otomatis.
            this.renderFlow(false);
        },

        autoLayoutFlow() {
            if (!flowEditor) return;

            const result = this.readFlowOrder();
            const order = result.error ? this.steps.map((step) => step.uid) : result.order;
            const positioned = [];
            let y = 92;

            order.forEach((stepUid) => {
                const nodeId = flowUidToNode[stepUid];
                const node = nodeId !== undefined ? flowEditor.getNodeFromId(nodeId) : false;
                if (!node) return;

                const x = 60;
                flowPositions[stepUid] = { x, y };
                node.pos_x = x;
                node.pos_y = y;

                const element = this.$refs.flowCanvas?.querySelector(`#node-${nodeId}`);
                if (element) {
                    element.style.left = `${x}px`;
                    element.style.top = `${y}px`;
                }

                positioned.push(nodeId);
                y += FLOW_STEP_GAP;
            });

            positioned.forEach((nodeId) => flowEditor.updateConnectionNodes(`node-${nodeId}`));
            flowEditor.zoom_reset();

            if (!result.error) this.applyFlowNumbers(result.order);
        },

        zoomFlowIn() {
            flowEditor?.zoom_in();
        },

        zoomFlowOut() {
            flowEditor?.zoom_out();
        },

        resetFlowZoom() {
            flowEditor?.zoom_reset();
        },
    };
};
