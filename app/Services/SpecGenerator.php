<?php

namespace App\Services;

use App\Models\TestBuilder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

class SpecGenerator
{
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
