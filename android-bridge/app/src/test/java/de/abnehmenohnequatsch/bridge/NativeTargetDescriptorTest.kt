package de.abnehmenohnequatsch.bridge

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class NativeTargetDescriptorTest {
    @Test
    fun acceptsEachSupportedExactTargetKind() {
        assertEquals(
            NativeTargetDescriptor(NativeTargetDescriptor.Kind.VIEW_ID, "com.android.chrome:id/url_bar"),
            NativeTargetDescriptor.fromJson(JSONObject("""{"viewId":"com.android.chrome:id/url_bar"}"""))
        )
        assertEquals(
            NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, "Continue"),
            NativeTargetDescriptor.fromJson(JSONObject("""{"text":"Continue"}"""))
        )
        assertEquals(
            NativeTargetDescriptor(NativeTargetDescriptor.Kind.CONTENT_DESCRIPTION, "Search"),
            NativeTargetDescriptor.fromJson(JSONObject("""{"contentDescription":"Search"}"""))
        )
    }

    @Test
    fun rejectsAmbiguousOrUnknownDescriptors() {
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"text":"Continue","viewId":"com.app:id/button"}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"text":"Continue","extra":true}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"css":"#submit"}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{}""")))
    }

    @Test
    fun rejectsNonStringBlankAndMalformedValues() {
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"text":null}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"text":42}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"text":"  "}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"viewId":"#submit"}""")))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject("""{"viewId":"com.app:id/"}""")))
    }

    @Test
    fun directlyConstructedDescriptorsAreAlsoValidated() {
        assertFalse(NativeTargetDescriptor(NativeTargetDescriptor.Kind.VIEW_ID, "#submit").isValid())
        assertFalse(NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, " ").isValid())
        assertFalse(NativeTargetDescriptor(NativeTargetDescriptor.Kind.TEXT, "x".repeat(501)).isValid())
        assertTrue(NativeTargetDescriptor(NativeTargetDescriptor.Kind.VIEW_ID, "com.app:id/submit").isValid())
    }

    @Test
    fun enforcesLengthBounds() {
        assertNull(NativeTargetDescriptor.fromJson(JSONObject().put("text", "x".repeat(501))))
        assertNull(NativeTargetDescriptor.fromJson(JSONObject().put("viewId", "a".repeat(201))))
        assertNotNull(NativeTargetDescriptor.fromJson(JSONObject().put("text", "x".repeat(500))))
    }
}
