package de.abnehmenohnequatsch.bridge

/**
 * Pure policy layer for selecting one Accessibility target.
 *
 * The Android service is responsible for producing a bounded candidate list
 * from the current foreground Chrome window. This class never traverses UI
 * nodes and never interprets CSS, XPath, coordinates, or executable content.
 */
data class NativeTargetCandidate(
    val viewId: String? = null,
    val text: String? = null,
    val contentDescription: String? = null,
    val enabled: Boolean,
    val editable: Boolean,
    val clickable: Boolean = true
)

object NativeActionPolicy {
    enum class Action { CLICK, FILL }

    enum class Rejection {
        NO_MATCH,
        AMBIGUOUS_MATCH,
        TARGET_DISABLED,
        TARGET_NOT_CLICKABLE,
        TARGET_NOT_EDITABLE
    }

    sealed class Decision {
        data class Accepted(val target: NativeTargetCandidate) : Decision()
        data class Rejected(val reason: Rejection) : Decision()
    }

    /**
     * Requires one exact match. Ambiguity is rejected even when only one of
     * the matching nodes is enabled. Fill is restricted to editable nodes.
     */
    fun evaluate(
        action: Action,
        descriptor: NativeTargetDescriptor,
        candidates: List<NativeTargetCandidate>
    ): Decision {
        val matches = candidates.filter { candidate ->
            when (descriptor.kind) {
                NativeTargetDescriptor.Kind.VIEW_ID -> candidate.viewId == descriptor.value
                NativeTargetDescriptor.Kind.TEXT -> candidate.text == descriptor.value
                NativeTargetDescriptor.Kind.CONTENT_DESCRIPTION ->
                    candidate.contentDescription == descriptor.value
            }
        }

        if (matches.isEmpty()) return Decision.Rejected(Rejection.NO_MATCH)
        if (matches.size != 1) return Decision.Rejected(Rejection.AMBIGUOUS_MATCH)

        val target = matches.single()
        if (!target.enabled) return Decision.Rejected(Rejection.TARGET_DISABLED)
        if (action == Action.CLICK && !target.clickable) {
            return Decision.Rejected(Rejection.TARGET_NOT_CLICKABLE)
        }
        if (action == Action.FILL && !target.editable) {
            return Decision.Rejected(Rejection.TARGET_NOT_EDITABLE)
        }
        return Decision.Accepted(target)
    }
}
