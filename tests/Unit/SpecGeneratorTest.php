<?php

namespace Tests\Unit\Services;

use App\Models\TestBuilder;
use App\Services\SpecGenerator;
use Illuminate\Support\Facades\File;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SpecGeneratorTest extends TestCase
{
    private SpecGenerator $generator;

    protected function setUp(): void
    {
        parent::setUp();

        $this->generator = new SpecGenerator();
    }

    protected function tearDown(): void
    {
        Mockery::close();
        parent::tearDown();
    }

    private function makeBuilder(array $steps = [], array $attrs = []): TestBuilder
    {
        $b = new TestBuilder();
        $b->name      = $attrs['name'] ?? 'Buat PO';
        $b->tags      = $attrs['tags'] ?? '@purchasing';
        $b->file_name = $attrs['file_name'] ?? 'buat-po.spec.ts';
        $b->steps     = $steps;

        return $b;
    }

    public function test_setiap_placeholder_di_template_punya_field_yang_sesuai(): void
    {
        foreach (config('builder_action') as $action => $cfg) {
            preg_match_all('/\{(\w+)\}/', $cfg['template'], $m);

            $placeholders = array_unique($m[1]);
            $fields       = array_keys($cfg['fields']);

            sort($placeholders);
            sort($fields);

            $this->assertSame(
                $fields,
                $placeholders,
                "Placeholder template dan fields untuk action '{$action}' tidak sama."
            );
        }
    }

    #[DataProvider('actionProvider')]
    public function test_setiap_action_menghasilkan_kode_yang_benar(array $step, string $expectedLine): void
    {
        $output = $this->generator->generate($this->makeBuilder([$step]));

        $this->assertStringContainsString("{\n    " . $expectedLine . "\n});", $output);
    }

    public static function actionProvider(): array
    {
        return [
            'login'         => [['action' => 'login'], 'await login(page);'],
            'goto'          => [['action' => 'goto', 'url' => '/purchasing/order'], 'await page.goto(baseUrl + "/purchasing/order");'],
            'waitLoading'   => [['action' => 'waitLoading'], 'await waitForLoading(page);'],
            'clickButton'   => [['action' => 'clickButton', 'text' => 'Simpan'], "await page.getByRole('button', { name: \"Simpan\" }).click();"],
            'clickText'     => [['action' => 'clickText', 'text' => 'Pembelian'], 'await page.getByText("Pembelian").first().click();'],
            'fill'          => [['action' => 'fill', 'label' => 'Keterangan', 'value' => 'E2E-123'], 'await page.getByLabel("Keterangan").fill("E2E-123");'],
            'select'        => [['action' => 'select', 'label' => 'Gudang', 'option' => 'Pusat'], 'await page.getByLabel("Gudang").selectOption({ label: "Pusat" });'],
            'check'         => [['action' => 'check', 'label' => 'Aktif'], 'await page.getByLabel("Aktif").check();'],
            'seeText'       => [['action' => 'seeText', 'text' => 'Berhasil'], 'await expect(page.getByText("Berhasil").first()).toBeVisible();'],
            'wait (angka)'  => [['action' => 'wait', 'seconds' => 2], 'await page.waitForTimeout(2 * 1000);'],
        ];
    }

    public function test_generate_menghasilkan_header_import_dan_judul_test(): void
    {
        $output = $this->generator->generate($this->makeBuilder([['action' => 'login']]));

        $this->assertStringContainsString('// File ini dibuat otomatis oleh Pembuat Skenario. Jangan diedit manual.', $output);
        $this->assertStringContainsString("import { test, expect } from '@playwright/test';", $output);
        $this->assertStringContainsString("import { login, waitForLoading, fillSelect2 } from '../utils/helpers';", $output);
        $this->assertStringContainsString("const baseUrl = process.env.BASE_URL || '';", $output);
        $this->assertStringContainsString("test('Buat PO @purchasing', async ({ page }) => {", $output);
    }

    public function test_generate_skenario_lengkap(): void
    {
        $steps = [
            ['action' => 'login'],
            ['action' => 'goto', 'url' => '/purchasing/order/create'],
            ['action' => 'waitLoading'],
            ['action' => 'fill', 'label' => 'Keterangan', 'value' => 'E2E-{waktu}'],
            ['action' => 'clickButton', 'text' => 'Simpan'],
            ['action' => 'seeText', 'text' => 'Berhasil'],
        ];

        $output = $this->generator->generate($this->makeBuilder($steps));

        $expectedBody = implode("\n", [
            '    await login(page);',
            '    await page.goto(baseUrl + "/purchasing/order/create");',
            '    await waitForLoading(page);',
            "    await page.getByLabel(\"Keterangan\").fill('E2E-' + Date.now());",
            "    await page.getByRole('button', { name: \"Simpan\" }).click();",
            '    await expect(page.getByText("Berhasil").first()).toBeVisible();',
        ]);

        $this->assertStringContainsString($expectedBody . "\n});", $output);
    }

    public function test_generate_tidak_meng_escape_slash(): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'goto', 'url' => '/a/b/c'],
        ]));

        $this->assertStringContainsString('"/a/b/c"', $output);
        $this->assertStringNotContainsString('\\/', $output);
    }

    public function test_generate_meng_escape_tanda_kutip_pada_nilai(): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'seeText', 'text' => 'Data "baru" tersimpan'],
        ]));

        $this->assertStringContainsString('getByText("Data \\"baru\\" tersimpan")', $output);
    }

    public function test_generate_meng_escape_tanda_kutip_pada_isian_fill(): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'fill', 'label' => 'Nama Toko', 'value' => 'Toko "Maju"'],
        ]));

        $this->assertStringContainsString(
            'await page.getByLabel("Nama Toko").fill("Toko \\"Maju\\"");',
            $output
        );
    }

    #[DataProvider('waktuPlaceholderProvider')]
    public function test_generate_hanya_menerjemahkan_placeholder_waktu_berawalan_e2e(string $input, string $expectedArg): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'fill', 'label' => 'Keterangan', 'value' => $input],
        ]));

        $this->assertStringContainsString(".fill({$expectedArg});", $output);
    }

    public static function waktuPlaceholderProvider(): array
    {
        return [
            'format standar E2E-{waktu}'        => ['E2E-{waktu}', "'E2E-' + Date.now()"],
            'E2E-{waktu} dengan suffix'         => ['E2E-{waktu}-TEST', "'E2E-' + Date.now() + '-TEST'"],
            'E2E- dengan sub-prefix dan waktu'  => ['E2E-PO-{waktu}', "'E2E-PO-' + Date.now()"],
            'escape kutip tunggal di dalam E2E-' => ["E2E-'{waktu}'", "'E2E-\\'' + Date.now() + '\\''"],
            'tanpa awalan E2E- tetap string'    => ['{waktu}', '"{waktu}"'],
            'awalan selain E2E- tetap string'   => ['PO-{waktu}', '"PO-{waktu}"'],
            'statis E2E-123 tetap string'       => ['E2E-123', '"E2E-123"'],
        ];
    }

    public function test_generate_mempertahankan_urutan_step(): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'login'],
            ['action' => 'goto', 'url' => '/a'],
            ['action' => 'clickButton', 'text' => 'Simpan'],
            ['action' => 'seeText', 'text' => 'Berhasil'],
        ]));

        $positions = [
            strpos($output, 'await login(page);'),
            strpos($output, 'page.goto'),
            strpos($output, '.click();'),
            strpos($output, 'toBeVisible'),
        ];

        $sorted = $positions;
        sort($sorted);

        $this->assertSame($sorted, $positions);
    }

    public function test_generate_tanpa_step_menghasilkan_body_kosong(): void
    {
        $output = $this->generator->generate($this->makeBuilder([]));

        $this->assertStringContainsString("async ({ page }) => {\n\n});", $output);
    }

    public function test_generate_value_string_untuk_wait_ikut_di_quote(): void
    {
        $output = $this->generator->generate($this->makeBuilder([
            ['action' => 'wait', 'seconds' => '2'],
        ]));

        $this->assertStringContainsString('await page.waitForTimeout(2 * 1000);', $output);
    }

    public function test_generate_melempar_exception_untuk_action_yang_tidak_terdaftar(): void
    {
        $this->expectException(\ErrorException::class);

        $this->generator->generate($this->makeBuilder([['action' => 'tidakAda']]));
    }

    public function test_save_spec_file_menulis_ke_folder_specs_dan_mengembalikan_path(): void
    {
        $expectedPath = base_path('tests-e2e/specs/builder-buat-po.spec.ts');

        File::shouldReceive('put')
            ->once()
            ->with($expectedPath, Mockery::on(fn ($content) => is_string($content)
                && str_contains($content, "test('Buat PO @purchasing'")));

        $path = $this->generator->saveSpecFile(
            $this->makeBuilder([['action' => 'login']], ['file_name' => 'buat-po.spec.ts'])
        );

        $this->assertSame($expectedPath, $path);
    }

    #[DataProvider('fileNameProvider')]
    public function test_nama_file_disanitasi_dengan_benar(string $rawName, string $expectedFile): void
    {
        $expectedPath = base_path('tests-e2e/specs/' . $expectedFile);

        File::shouldReceive('put')->once()->with($expectedPath, Mockery::type('string'));

        $path = $this->generator->saveSpecFile(
            $this->makeBuilder([], ['file_name' => $rawName])
        );

        $this->assertSame($expectedPath, $path);
    }

    public static function fileNameProvider(): array
    {
        return [
            'ekstensi spec.ts dibuang'          => ['login.spec.ts', 'builder-login.spec.ts'],
            'spasi dan huruf besar jadi slug'   => ['Tes Pembelian Baru.ts', 'builder-tes-pembelian-baru.spec.ts'],
            'prefix builder- tidak ganda'       => ['builder-abc', 'builder-abc.spec.ts'],
            'path traversal dibuang (basename)' => ['../../etc/passwd', 'builder-passwd.spec.ts'],
            'tanpa ekstensi'                    => ['skenario-po', 'builder-skenario-po.spec.ts'],
        ];
    }

    public function test_nama_file_yang_slug_nya_kosong_memakai_fallback_timestamp(): void
    {
        File::shouldReceive('put')
            ->once()
            ->with(
                Mockery::pattern('#tests-e2e[/\\\\]specs[/\\\\]builder-skenario-\d+\.spec\.ts$#'),
                Mockery::type('string')
            );

        $path = $this->generator->saveSpecFile(
            $this->makeBuilder([], ['file_name' => '!!!'])
        );

        $this->assertMatchesRegularExpression('#builder-skenario-\d+\.spec\.ts$#', $path);
    }
}
