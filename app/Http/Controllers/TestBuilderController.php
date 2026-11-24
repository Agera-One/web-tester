<?php

namespace App\Http\Controllers;

use App\Models\TestBuilder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;

class TestBuilderController extends Controller
{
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
        return view('test_builders.create');
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request)
    {
        //
    }

    /**
     * Display the specified resource.
     */
    public function show(string $id)
    {
        //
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
            // Menghapus file fisik dari direktori
            File::delete($path);
            $testBuilder->delete();
            return redirect()->route('tests.index')->with('success', 'Skenario berhasil dihapus!');
        }
        return redirect()->route('tests.index')->with('error', 'Skenario gagal dihapus.');
    }
}
