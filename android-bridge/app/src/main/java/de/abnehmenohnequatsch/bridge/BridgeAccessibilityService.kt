package de.abnehmenohnequatsch.bridge

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

class BridgeAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // M0 deliberately collects no page text or node references.
        // Snapshot support will be added with redaction and generation checks.
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        var instance: BridgeAccessibilityService? = null
            private set
    }
}
