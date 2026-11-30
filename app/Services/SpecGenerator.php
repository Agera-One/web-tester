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
                $replacement = $this->formatValue($key, $value);
                $template = str_replace($placeholder, $replacement,$template);
            }

            $lines[] = '    ' . $template;
        }

        $body = implode("\n", $lines);

        $tags = array_map(fn ($tag) => '@' . $tag, (array) $b->tags);
        $title = $this->toSingleQuotedJsString(trim($b->name . ' ' . implode(' ', $tags)));

        return <<<TS
// File ini dibuat otomatis oleh Pembuat Skenario. Jangan diedit manual.
import { test, expect } from '@playwright/test';
import { login, waitForLoading, fillSelect2 } from '../utils/helpers';

const baseUrl = process.env.BASE_URL || '';

test({$title}, async ({ page }) => {
{$body}
});
TS;
    }

    private function formatValue(string $key, mixed $value): string
    {
        if ($key === 'seconds') {
            return (string) (int) round((float) $value * 1000);
        }

        $parts = explode('{waktu}', (string) $value);
        $expressions = [];

        foreach ($parts as $index => $part) {
            if ($part !== '') {
                $expressions[] = $this->toSingleQuotedJsString($part);
            }

            if ($index < count($parts) - 1) {
                $expressions[] = 'Date.now()';
            }
        }

        return implode(' + ', $expressions);
    }

    private function toSingleQuotedJsString(string $text): string
    {
        $json = json_encode($text, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $inner = substr($json, 1, -1);
        $inner = str_replace(['\"', "'"], ['"', "\\'"], $inner);

        return "'" . $inner . "'";
    }

    public function saveSpecFile(TestBuilder $b): string
    {
        $cleanFileName = $this->sanitizeFileName($b->file_name);
        $path = base_path('tests-e2e/specs/' . $cleanFileName);

        File::ensureDirectoryExists(dirname($path));
        File::put($path, $this->generate($b));

        return $cleanFileName;
    }

    public function sanitizeFileName(string $rawName): string
    {
        $base = Str::before(basename($rawName), '.');
        $slug = Str::replaceStart('builder-', '', Str::slug($base));

        if (empty($slug)) {$slug = 'skenario-' . time();
        }

        return 'builder-' . $slug . '.spec.ts';
    }
}
