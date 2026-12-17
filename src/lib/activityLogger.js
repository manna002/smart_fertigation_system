// Persists user & system actions (Valve, Mode, Thresholds, Login) to MongoDB via /api/activities
export async function logActivity(userId, userEmail, action, details, deviceId = 'CLIENT-KIT-001') {
  try {
    const baseUrl = import.meta.env.PROD
      ? '/api'
      : (import.meta.env.VITE_API_URL || 'http://localhost:5000/api')

    await fetch(`${baseUrl}/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: userId || '',
        userEmail: userEmail || 'system',
        action,
        details: details || '',
        deviceId: deviceId || 'CLIENT-KIT-001',
      }),
    })
  } catch (err) {
    console.warn(`[Activity] Failed to record ${action}:`, err)
  }
}
