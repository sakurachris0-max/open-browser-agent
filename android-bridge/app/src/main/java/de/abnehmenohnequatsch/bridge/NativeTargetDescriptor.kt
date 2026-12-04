package de.abnehmenohnequatsch.bridge

import org.json.JSONObject

/**
 * A deliberately small, typed Accessibility target. This is not a CSS/XPath
 * selector and must never be interpreted as one.
 */
data class NativeTargetDescriptor(
    val kind: Kind,
    val value: String
) {
    enum class Kind { VIEW_ID, TEXT, CONTENT_DESCRIPTION }

    /** Validate even descriptors constructed directly in Kotlin, not only JSON input. */
    fun isValid(): Boolean {
        if (value.isBlank()) return false
        return when (kind) {
            Kind.VIEW_ID -> value.length <= MAX_VIEW_ID_LENGTH && VIEW_ID_PATTERN.matches(value)
            Kind.TEXT, Kind.CONTENT_DESCRIPTION -> value.length <= MAX_TEXT_LENGTH
        }
    }

    companion object {
        private const val MAX_VIEW_ID_LENGTH = 200
        private const val MAX_TEXT_LENGTH = 500
        private val VIEW_ID_PATTERN =
            Regex("^[A-Za-z][A-Za-z0-9_.]*:id/[A-Za-z][A-Za-z0-9_]*$")

        /**
         * Accept exactly one known key. Unknown keys and ambiguous descriptors
         * are rejected rather than silently ignored.
         */
        fun fromJson(json: JSONObject): NativeTargetDescriptor? {
            val keys = mutableListOf<String>()
            val iterator = json.keys()
            while (iterator.hasNext()) keys += iterator.next()
            if (keys.size != 1) return null

            val key = keys.single()
            val raw = json.opt(key) as? String ?: return null
            val descriptor = when (key) {
                "viewId" -> NativeTargetDescriptor(Kind.VIEW_ID, raw)
                "text" -> NativeTargetDescriptor(Kind.TEXT, raw)
                "contentDescription" -> NativeTargetDescriptor(Kind.CONTENT_DESCRIPTION, raw)
                else -> return null
            }
            return descriptor.takeIf { it.isValid() }
        }
    }
}
