package de.abnehmenohnequatsch.bridge

import org.junit.Assert.*
import org.junit.Test

class NativeActionPolicyTest {
    private val descriptor = NativeTargetDescriptor(
        NativeTargetDescriptor.Kind.TEXT, "Continue"
    )

    private fun candidate(
        text: String = "Continue",
        enabled: Boolean = true,
        editable: Boolean = false,
        clickable: Boolean = true
    ) = NativeTargetCandidate(text = text, enabled = enabled, editable = editable, clickable = clickable)

    @Test
    fun acceptsExactlyOneEnabledClickTarget() {
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, descriptor, listOf(candidate())
        )
        assertTrue(result is NativeActionPolicy.Decision.Accepted)
        assertEquals(candidate(), (result as NativeActionPolicy.Decision.Accepted).target)
    }

    @Test
    fun rejectsMissingTarget() {
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, descriptor, listOf(candidate(text = "Cancel"))
        )
        assertEquals(
            NativeActionPolicy.Rejection.NO_MATCH,
            (result as NativeActionPolicy.Decision.Rejected).reason
        )
    }

    @Test
    fun rejectsAmbiguousTargetsEvenIfOnlyOneIsEnabled() {
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, descriptor,
            listOf(candidate(enabled = true), candidate(enabled = false))
        )
        assertEquals(
            NativeActionPolicy.Rejection.AMBIGUOUS_MATCH,
            (result as NativeActionPolicy.Decision.Rejected).reason
        )
    }

    @Test
    fun rejectsDisabledTarget() {
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, descriptor, listOf(candidate(enabled = false))
        )
        assertEquals(
            NativeActionPolicy.Rejection.TARGET_DISABLED,
            (result as NativeActionPolicy.Decision.Rejected).reason
        )
    }

    @Test
    fun clickRequiresAnExplicitlyClickableTarget() {
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, descriptor, listOf(candidate(clickable = false))
        )
        assertEquals(
            NativeActionPolicy.Rejection.TARGET_NOT_CLICKABLE,
            (result as NativeActionPolicy.Decision.Rejected).reason
        )
    }

    @Test
    fun fillRequiresAnEditableTarget() {
        val rejected = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.FILL, descriptor, listOf(candidate(editable = false))
        )
        assertEquals(
            NativeActionPolicy.Rejection.TARGET_NOT_EDITABLE,
            (rejected as NativeActionPolicy.Decision.Rejected).reason
        )

        val accepted = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.FILL, descriptor, listOf(candidate(editable = true))
        )
        assertTrue(accepted is NativeActionPolicy.Decision.Accepted)
    }

    @Test
    fun matchesOnlyTheSelectedDescriptorFieldExactly() {
        val byId = NativeTargetDescriptor(
            NativeTargetDescriptor.Kind.VIEW_ID, "com.example:id/continue"
        )
        val result = NativeActionPolicy.evaluate(
            NativeActionPolicy.Action.CLICK, byId,
            listOf(NativeTargetCandidate(
                viewId = "com.example:id/continue",
                text = "Continue",
                enabled = true,
                editable = false
            ))
        )
        assertTrue(result is NativeActionPolicy.Decision.Accepted)
    }
}
