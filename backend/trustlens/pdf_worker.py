"""Isolated text-only PDF extraction. Never render actions, execute code, or OCR."""
import io
import json
import sys


class ExtractionError(ValueError):
    pass


_memory_job = None
MEMORY_LIMIT_BYTES = 512 * 1024 * 1024


def _watch_peak_rss(limit: int, interval: float = 0.02):
    """Kill this process once its peak resident memory passes the limit.

    macOS refuses to lower RLIMIT_AS/RLIMIT_DATA below the (very large) virtual
    address space every arm64 process already reserves, so enforce the documented
    limit on resident memory instead. pypdf's own decompression caps keep single
    allocations far below the limit, so polling catches growth before it matters.
    """
    import os
    import resource
    import threading
    import time

    def watch():
        while True:
            # ru_maxrss is reported in bytes on macOS.
            if resource.getrusage(resource.RUSAGE_SELF).ru_maxrss > limit:
                sys.stdout.write(json.dumps({"error": "PDF extraction exceeded the memory limit"}))
                sys.stdout.flush()
                os._exit(1)
            time.sleep(interval)

    threading.Thread(target=watch, name="pdf-memory-watchdog", daemon=True).start()


def limit_memory():
    """Constrain this disposable parser process, never the API or model server."""
    if sys.platform == "darwin":
        _watch_peak_rss(MEMORY_LIMIT_BYTES)
        return
    if sys.platform != "win32":
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (MEMORY_LIMIT_BYTES,) * 2)
        return
    import ctypes
    from ctypes import wintypes
    class Basic(ctypes.Structure):
        _fields_ = [("process_time", ctypes.c_longlong), ("job_time", ctypes.c_longlong),
                    ("flags", wintypes.DWORD), ("min_ws", ctypes.c_size_t), ("max_ws", ctypes.c_size_t),
                    ("active", wintypes.DWORD), ("affinity", ctypes.c_size_t),
                    ("priority", wintypes.DWORD), ("scheduling", wintypes.DWORD)]
    class IO(ctypes.Structure):
        _fields_ = [(name, ctypes.c_ulonglong) for name in ("read_ops", "write_ops", "other_ops", "read_bytes", "write_bytes", "other_bytes")]
    class Extended(ctypes.Structure):
        _fields_ = [("basic", Basic), ("io", IO), ("process_memory", ctypes.c_size_t),
                    ("job_memory", ctypes.c_size_t), ("peak_process", ctypes.c_size_t), ("peak_job", ctypes.c_size_t)]
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    global _memory_job
    _memory_job = kernel.CreateJobObjectW(None, None)
    info = Extended()
    info.basic.flags = 0x100  # JOB_OBJECT_LIMIT_PROCESS_MEMORY
    info.process_memory = MEMORY_LIMIT_BYTES
    if not _memory_job or not kernel.SetInformationJobObject(_memory_job, 9, ctypes.byref(info), ctypes.sizeof(info)) or not kernel.AssignProcessToJobObject(_memory_job, kernel.GetCurrentProcess()):
        raise ExtractionError("PDF parser memory isolation unavailable on this host")


def limit_cpu(seconds: int):
    """Hard CPU bound that holds even if the parent stops waiting."""
    if sys.platform == "win32":
        return
    import resource
    try:
        resource.setrlimit(resource.RLIMIT_CPU, (seconds, seconds + 1))
    except (ValueError, OSError):
        pass  # The parent's wall-clock timeout still applies.


def extract(data: bytes, max_pages: int, max_text_bytes: int) -> dict:
    from pypdf import PdfReader, __version__, apply_configuration
    with apply_configuration(maximum_declared_stream_length=8_000_000,
            array_based_stream_maximum_output_length=8_000_000,
            zlib_maximum_output_length=8_000_000, lzw_maximum_output_length=8_000_000,
            run_length_maximum_output_length=8_000_000, stream_decoding_work_maximum_length=32_000_000,
            stream_parsing_work_maximum_count=200_000, page_tree_maximum_entries=512,
            page_tree_maximum_depth=32, array_maximum_element_count=10_000,
            dictionary_maximum_element_count=10_000, jbig2dec_binary=None):
        reader = PdfReader(io.BytesIO(data), strict=False, root_object_recovery_limit=1000, xref_stream_maximum_entries=200_000)
        if reader.is_encrypted:
            raise ExtractionError("Encrypted PDFs are not supported")
        if len(reader.pages) > max_pages:
            raise ExtractionError("PDF exceeds the page limit")
        lines, pages, warnings = [], [], []
        for number, page in enumerate(reader.pages, 1):
            extracted = [line.rstrip() for line in (page.extract_text() or "").splitlines()]
            while extracted and not extracted[-1]:
                extracted.pop()
            if not any(line.strip() for line in extracted):
                warnings.append(f"Page {number} has no extractable text; OCR is not performed.")
                continue
            if any("\x00" in line for line in extracted):
                raise ExtractionError("PDF text contains unsupported null characters")
            if lines:
                lines.append("")
            start = len(lines) + 1
            lines.extend(extracted)
            pages.append({"page": number, "start_line": start, "end_line": len(lines)})
            if len("\n".join(lines).encode("utf-8")) > max_text_bytes:
                raise ExtractionError("Extracted PDF text exceeds the file text limit")
        if not pages:
            raise ExtractionError("PDF has no extractable text; scanned PDFs need OCR")
        return {"content": "\n".join(lines), "pages": pages, "page_count": len(reader.pages),
                "extraction_method": f"pypdf-{__version__}:plain-text-v1", "warnings": warnings}


def main():
    limit_memory()
    source_limit, page_limit, text_limit, *cpu = map(int, sys.argv[1:])
    limit_cpu(cpu[0] if cpu else 60)
    data = sys.stdin.buffer.read(source_limit + 1)
    if len(data) > source_limit:
        raise ExtractionError("PDF source exceeds the byte limit")
    result = extract(data, page_limit, text_limit)
    sys.stdout.write(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    try:
        main()
    except ExtractionError as exc:
        sys.stdout.write(json.dumps({"error": str(exc)}))
        raise SystemExit(1)
    except Exception:
        # Parser diagnostics may contain untrusted PDF data. Keep those private.
        sys.stdout.write(json.dumps({"error": "Malformed or unsupported PDF"}))
        raise SystemExit(1)
