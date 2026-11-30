<?php

namespace App\Http\Controllers;

use App\Http\Requests\PreviewTestBuilderRequest;
use App\Http\Requests\StoreTestBuilderRequest;
use App\Models\TestBuilder;
use App\Services\SpecGenerator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;

class TestBuilderController extends TestCatalogController
{
    public function __construct(protected SpecGenerator $specGenerator) {}

    /**
     * Display a listing of the resource.
     */
    public function index()
    {
        $builders = TestBuilder::latest()->get();

        return view('test_builders.index', compact('builders'));
    }

    /**
     * Show the form for creating a new resource.
     */
    public function create()
    {
        $oldSteps = json_decode((string) old('steps', ''), true);

        $actions = collect(config('builder_action'))
            ->map(fn (array $action) => [
                'label'  => $action['label'],
                'fields' => $action['fields'],
            ])
            ->all();

        $builderConfig = [
            'actions'    => $actions,
            'name'       => old('name', ''),
            'tags'       => preg_split('/\s+/', (string) old('tags', ''), -1, PREG_SPLIT_NO_EMPTY),
            'steps'      => is_array($oldSteps) && count($oldSteps) ? array_values($oldSteps) : [['action' => 'login']],
            'previewUrl' => route('test-builders.preview'),
            'csrf'       => csrf_token(),
        ];

        return view('test_builders.create', compact('actions', 'builderConfig'));
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(StoreTestBuilderRequest $request)
    {
        $testBuilder = TestBuilder::create($request->validated() + ['user_id' => auth()->id()]);

        $fileName = $this->specGenerator->saveSpecFile($testBuilder);
        $syncResult = $this->performSync();

        $message = "Skenario pengujian '{$fileName}' berhasil dibuat";
        $message .= $syncResult['success']
            ? ' dan disinkronkan ke katalog pengujian.'
            : ', namun sinkronisasi katalog mencatat: ' . $syncResult['message'];

        return redirect()
            ->route('test-builders.index')
            ->with($syncResult['success'] ? 'success' : 'warning', $message);
    }

    public function preview(PreviewTestBuilderRequest $request)
    {
        $builder = (new TestBuilder)->forceFill($request->validated());

        return response()->json(['code' => $this->specGenerator->generate($builder)]);
    }

    /**
     * Show the form for editing the specified resource.
     */
    public function edit(TestBuilder $testBuilder)
    {
        $filename = $testBuilder->file_name;
        $path = base_path('tests-e2e/specs/' . $filename);

        if (!File::exists($path)) {
            return redirect()->route('test-builders.index')->with('error', 'File skenario tidak ditemukan.');
        }

        $content = File::get($path);

        return view('tests.edit', compact('filename', 'content'));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, string $id)
    {
        //
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(TestBuilder $testBuilder)
    {
        $path = base_path('tests-e2e/specs/' . $testBuilder->file_name);

        if (File::exists($path)) {
            File::delete($path);
            $testBuilder->delete();

            return redirect()->route('test-builders.index')->with('success', 'Skenario berhasil dihapus!');
        }

        return redirect()->route('test-builders.index')->with('error', 'Skenario gagal dihapus.');
    }
}
