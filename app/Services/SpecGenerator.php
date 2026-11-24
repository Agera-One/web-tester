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
            $config = config('builder_action.' . $action);
            $template = $config['template'];

            $fields = array_diff_key($step, ['action' => true]);

            foreach ($fields as $key => $value) {
                $placeholder = '{' . $key . '}';
                $replacement = $this->formatValue($value);
                $template = str_replace($placeholder, $replacement,$template);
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

    private function formatValue(mixed $value): string
    {
        if (is_string($value) && str_starts_with($value, 'E2E-') && str_contains($value, '{waktu}')) {$parts = explode('{waktu}', $value);$expressions = [];

            foreach ($parts as $index =>$part) {
                if ($part !== '') {
                    $escaped = str_replace(["\\", "'"], ["\\\\", "\\'"], $part);
                    $expressions[] = "'{$escaped}'";
                }

                if ($index < count($parts) - 1) {$expressions[] = 'Date.now()';
                }
            }

            return implode(' + ', $expressions);
        }

        $formattedValue = is_numeric($value) ? $value + 0 :$value;

        return json_encode($formattedValue, JSON_UNESCAPED_SLASHES);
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

        if (empty($slug)) {$slug = 'skenario-' . time();
        }

        return 'builder-' . $slug . '.spec.ts';
    }
}
