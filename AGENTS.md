# Repository Guidelines

## Project Structure & Module Organization
- Keep runtime code in `src/video_download/` with an `__main__.py` entry so `python -m video_download` works.
- Place provider adapters in `src/video_download/providers/`, pipelines in `src/video_download/pipelines/`, and shared helpers in `src/video_download/utils/`.
- Mirror that layout in `tests/` (`tests/providers/test_youtube.py`) and keep sample manifests or clips under `tests/fixtures/`.
- Note new top-level folders in this guide as the repository evolves.

## Build, Test, and Development Commands
- Create the env: `python -m venv .venv && source .venv/bin/activate`.
- Install deps: `pip install -r requirements.txt` and `pip install -r requirements-dev.txt`.
- Run quality gates: `ruff check src tests` for linting, `mypy src` for typing.
- Execute the suite: `pytest`.
- Smoke test the CLI: `python -m video_download --url https://example.com/demo --output tmp/demo.mp4`.

## Coding Style & Naming Conventions
- Follow PEP 8 with 4-space indentation, snake_case functions, PascalCase classes, and type hints on public APIs.
- Keep modules focused (≈300 lines) and lift reusable helpers into `utils`.
- Name provider modules `*_provider.py`, pipeline jobs `<task>_job.py`.
- Format with `black src tests`; batch larger formatting-only changes into isolated commits.

## Testing Guidelines
- Use pytest with descriptive names like `test_youtube_provider_handles_404` and prefer `@pytest.mark.parametrize` for codec permutations.
- Store lightweight fixtures under `tests/fixtures/`; avoid bundling real customer media.
- Mock HTTP clients and filesystem writes to keep the default run offline, tagging live checks as `@pytest.mark.integration`.
- Target ≥90% coverage for `pipelines`, `providers`, and `utils`; log justified gaps in `tests/README.md` before merge.

## Commit & Pull Request Guidelines
- Adopt Conventional Commits (`feat:`, `fix:`, `perf:`, `chore:`) with ≤72 character subjects and bodies capturing context plus follow-up actions.
- Reference tickets with `Refs #123` or `Fixes #123` and include rollback notes when touching download flows.
- Pull requests should list scope, verification commands (`pytest`, `ruff`, CLI smoke test), and screenshots or logs for user-visible changes.
- Request review from the appropriate domain maintainer and wait for CI green before merging.

## Security & Configuration Tips
- Keep secrets in `.env` (gitignored) and load them via `os.getenv`; never hardcode API keys.
- Download temporary assets into `tmp/` and clean them in teardown hooks to avoid leaking media.
- Vet new dependencies with `pip-audit` (or equivalent) and record residual risk in the pull request.
