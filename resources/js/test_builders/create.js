window.skenarioBuilder = function (config) {
    let uid = 0;

    return {
        actions: config.actions,
        name: config.name || '',
        fileName: config.fileName || '',
        tagText: config.tags.join(' '),
        steps: config.steps.map((step) => ({ ...step, uid: ++uid })),

        dragReady: null,
        dragUid: null,
        overUid: null,

        previewOpen: false,
        previewLoading: false,
        previewCode: '',
        previewError: '',

        init() {
            const root = this.$root;
            document.addEventListener('turbo:before-cache', () => {
                root.querySelectorAll('[data-generated]').forEach((el) => el.remove());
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

        async preview() {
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
    };
};
