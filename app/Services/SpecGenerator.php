<?php

namespace App\Services;

use App\Models\TestBuilder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class SpecGenerator
{
    public function generate(TestBuilder $b): string
    {
        $lines = [];

        foreach ($b->steps as $step) {
            $action = $step['action'];
            $config = config('builder_action.'.$action);
            $template = $config['template'];

            $fields = array_diff_key($step, ['action' => true]);

            foreach ($fields as $key => $value) {
                $placeholder = '{' . $key . '}';
                $template = str_replace($placeholder, json_encode($value, JSON_UNESCAPED_SLASHES), $template);
            }

            $lines[] = '    ' . $template;
        }

        $body = implode("\n", $lines);

        return <<<TS
// File ini dibuat otomatis oleh Pembuat Skenario. Jangan diedit manual.
import { test, expect } from '@playwright/test';
import { login, waitForLoading, fillSelect2 } from '../utils/helpers';

const baseUrl = process.env.BASE_URL || '';

test('{$b->name} {$b->tags}', async ({ page }) => {
{$body}
});
TS;
    }

    public function saveSpecFile(TestBuilder $b): string
    {
        $cleanFileName = $this->sanitizeFileName($b->file_name);
        $path = base_path('tests-e2e/specs/' . $cleanFileName);

        File::put($path, $this->generate($b));

        return $path;
    }

    private function sanitizeFileName(string $rawName): string
    {
        $base = Str::before(basename($rawName), '.');
        $slug = Str::replaceStart('builder-', '', Str::slug($base));

        if (empty($slug)) {
            $slug = 'skenario-' . time();
        }

        return 'builder-' . $slug . '.spec.ts';
    }
}
