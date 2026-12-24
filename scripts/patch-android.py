#!/usr/bin/env python3
"""Patch Tauri-generated AndroidManifest.xml and MainActivity.kt for AdCode."""

import glob
import os
import re
import sys

manifest_path = "src-tauri/gen/android/app/src/main/AndroidManifest.xml"
if not os.path.isfile(manifest_path):
    sys.exit(f"AndroidManifest.xml tidak ditemukan di {manifest_path}")

with open(manifest_path, "r", encoding="utf-8") as f:
    xml = f.read()

perms = [
    (
        "android.permission.READ_EXTERNAL_STORAGE",
        '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    ),
    (
        "android.permission.WRITE_EXTERNAL_STORAGE",
        '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    ),
    (
        "android.permission.MANAGE_EXTERNAL_STORAGE",
        '<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />',
    ),
]
missing = [
    tag
    for name, tag in perms
    if not re.search(rf'android:name="{re.escape(name)}"', xml)
]
if missing:
    inject = "\n    ".join(missing)
    xml = re.sub(r"<application\b", f"    {inject}\n\n    <application", xml, count=1)

if "android:requestLegacyExternalStorage" not in xml:
    xml = re.sub(
        r"<application\b",
        '<application android:requestLegacyExternalStorage="true"',
        xml,
        count=1,
    )

if "android:windowSoftInputMode" in xml:
    xml = re.sub(
        r'android:windowSoftInputMode="[^"]*"',
        'android:windowSoftInputMode="adjustResize"',
        xml,
    )
else:
    xml = re.sub(
        r"<activity\b",
        '<activity android:windowSoftInputMode="adjustResize"',
        xml,
        count=1,
    )

with open(manifest_path, "w", encoding="utf-8") as f:
    f.write(xml)

print("=== Patched AndroidManifest.xml ===")

kt_files = glob.glob(
    "src-tauri/gen/android/app/src/main/java/**/MainActivity.kt", recursive=True
)
if not kt_files:
    sys.exit("MainActivity.kt tidak ditemukan!")

kt_path = kt_files[0]
with open(kt_path, "r", encoding="utf-8") as f:
    kt = f.read()

pkg_match = re.search(r"^package\s+([A-Za-z0-9_.]+)", kt, re.MULTILINE)
pkg = pkg_match.group(1) if pkg_match else "com.adcode.mobile"
use_edge = "enableEdgeToEdge" in kt

edge_import = "import androidx.activity.enableEdgeToEdge\n" if use_edge else ""
edge_call = "        enableEdgeToEdge()\n" if use_edge else ""

final_kt = f"""package {pkg}

import android.Manifest
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
{edge_import}class MainActivity : TauriActivity() {{
    override fun onCreate(savedInstanceState: Bundle?) {{
{edge_call}        super.onCreate(savedInstanceState)
        requestAdCodeStorageAccess()
    }}

    private fun requestAdCodeStorageAccess() {{
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {{
            if (!Environment.isExternalStorageManager()) {{
                AlertDialog.Builder(this)
                    .setTitle("Izin Penyimpanan AdCode")
                    .setMessage("Aktifkan \\"Akses semua file\\" agar proyek dan file kode di /storage/emulated/0/AdCode bisa disimpan serta dibuka langsung.")
                    .setPositiveButton("Buka Pengaturan") {{ _, _ ->
                        try {{
                            val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION)
                            intent.data = Uri.parse("package:$packageName")
                            startActivity(intent)
                        }} catch (e: Exception) {{
                            val intent = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
                            startActivity(intent)
                        }}
                    }}
                    .setNegativeButton("Nanti", null)
                    .show()
            }}
        }} else {{
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {{
                requestPermissions(
                    arrayOf(
                        Manifest.permission.READ_EXTERNAL_STORAGE,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE
                    ),
                    1001
                )
            }}
        }}
    }}
}}
"""

with open(kt_path, "w", encoding="utf-8") as f:
    f.write(final_kt)

print("=== Patched MainActivity.kt ===")
