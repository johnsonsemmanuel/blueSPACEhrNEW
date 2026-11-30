import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { CalendarPlus, Send, Phone, MapPin, Users, FileText, Eye, Edit3, CheckCircle, Sun, Moon } from 'lucide-react'
import api from '../lib/api'
import { useAuth } from '../context/AuthContext'
import Card from '../components/ui/Card'
import Input from '../components/ui/Input'
import Select from '../components/ui/Select'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import toast from 'react-hot-toast'

export default function ApplyLeave() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [leaveTypes, setLeaveTypes] = useState([])
  const [employees, setEmployees] = useState([])
  const [balance, setBalance] = useState([])
  const [holidays, setHolidays] = useState([])
  const [loading, setLoading] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [form, setForm] = useState({
    leave_type_id: '',
    start_date: '',
    end_date: '',
    leave_reason: '',
    handover_to: '',
    handover_notes: '',
    is_half_day: false,
    half_day_type: '',
    contact_during_leave: '',
    leave_address: '',
  })
  const [errors, setErrors] = useState({})
  const [draft, setDraft] = useState(null)

  useEffect(() => {
    api.get('/leave-types').then(r => setLeaveTypes(r.data)).catch(() => {})
    api.get('/leaves/balance').then(r => setBalance(r.data)).catch(() => {})
    api.get('/leaves/holidays').then(r => setHolidays(r.data)).catch(() => {})
  }, [])

  // Show all staff, but flag anyone who is on leave / pending leave during the
  // chosen period so the dropdown can disable them with a badge.
  useEffect(() => {
    const parts = []
    if (form.start_date) parts.push(`start_date=${encodeURIComponent(form.start_date)}`)
    if (form.end_date) parts.push(`end_date=${encodeURIComponent(form.end_date)}`)
    if (user?.employeeId) parts.push(`exclude_employee_id=${encodeURIComponent(user.employeeId)}`)
    const params = parts.length ? `?${parts.join('&')}` : ''
    let cancelled = false
    api.get(`/employees/list${params}`)
      .then(r => { if (!cancelled) setEmployees(r.data || []) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [form.start_date, form.end_date, user?.employeeId])

  // Load draft from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem('applyLeaveDraft')
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        setForm(parsed)
      } catch (e) {
        console.warn('Failed to parse leave draft', e)
      }
    }
  }, [])

  // Save draft to localStorage on form changes (debounced)
  useEffect(() => {
    const handler = setTimeout(() => {
      localStorage.setItem('applyLeaveDraft', JSON.stringify(form))
    }, 1000)
    return () => clearTimeout(handler)
  }, [form])

  // Global shortcut: Press '+' to focus on leave type select (or reset form?)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === '+' && !e.shiftKey) {
        e.preventDefault()
        // Focus on leave type select
        const select = document.querySelector('select[name="leave_type_id"]')
        if (select) select.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  const selectedType = leaveTypes.find(lt => lt.id === parseInt(form.leave_type_id))
  const remainingBalance = balance.find(b => b.id === parseInt(form.leave_type_id))?.remaining

  function getDateRange(start, end) {
    const dates = []
    const current = new Date(start)
    const last = new Date(end)
    while (current <= last) {
      dates.push(current.toISOString().split('T')[0])
      current.setDate(current.getDate() + 1)
    }
    return dates
  }

  function countWorkingDays(start, end) {
    const allDates = getDateRange(start, end)
    const holidaySet = new Set()
    holidays.forEach(h => {
      const hDates = getDateRange(h.date, h.end_date || h.date)
      hDates.forEach(d => holidaySet.add(d))
    })
    return allDates.filter(d => {
      const day = new Date(d).getDay()
      return day !== 0 && day !== 6 && !holidaySet.has(d)
    }).length
  }

  const diffDays = form.start_date && form.end_date && !form.is_half_day
    ? countWorkingDays(form.start_date, form.end_date) || 1
    : form.is_half_day ? 0.5 : 0

  const handoverEmp = employees.find(e => e.id === parseInt(form.handover_to))

  // Validation function
  function validateForm(values) {
    const errors = {}
    if (!values.leave_type_id) errors.leave_type_id = 'Leave type is required'
    if (!values.start_date) errors.start_date = 'Start date is required'
    if (!values.end_date) errors.end_date = 'End date is required'
    if (values.is_half_day && !values.half_day_type) errors.half_day_type = 'Please select Morning or Afternoon'
    if (!values.leave_reason.trim()) errors.leave_reason = 'Reason is required'
    if (!values.handover_to) errors.handover_to = 'Handover person is required'
    if (values.handover_to && employees.length > 0) {
      const selected = employees.find(e => Number(e.id) === Number(values.handover_to))
      if (!selected || selected.on_leave || selected.is_self) {
        errors.handover_to = selected?.on_leave
          ? 'The selected person is on leave during this period. Please choose someone else.'
          : 'Handover person is not available. Please choose someone else.'
      }
    }
    if (values.start_date && values.end_date && !values.is_half_day && new Date(values.end_date) < new Date(values.start_date)) {
      errors.end_date = 'End date must be after start date'
    }
    const remaining = balance.find(b => b.id === parseInt(values.leave_type_id))?.remaining
    if (remaining !== undefined) {
      const diff = values.start_date && values.end_date && !values.is_half_day
        ? countWorkingDays(values.start_date, values.end_date) || 1
        : values.is_half_day ? 0.5 : 0
      if (diff > remaining) {
        errors.balance = `Insufficient balance. You have ${remaining} days remaining.`
      }
    }
    return errors
  }

  // Run validation whenever form changes (excluding loading state)
  useEffect(() => {
    if (!loading) {
      const newErrors = validateForm(form)
      setErrors(newErrors)
    }
  }, [form, loading, employees])

  const handleHalfDayToggle = (checked) => {
    if (checked) {
      setForm(prev => ({
        ...prev,
        is_half_day: true,
        half_day_type: '',
        end_date: prev.start_date || prev.end_date,
      }))
    } else {
      setForm(prev => ({
        ...prev,
        is_half_day: false,
        half_day_type: '',
      }))
    }
  }

  const handleStartDateChange = (val) => {
    setForm(prev => ({
      ...prev,
      start_date: val,
      end_date: prev.is_half_day ? val : prev.end_date,
    }))
  }

  const handlePreview = (e) => {
    e.preventDefault()
    // Check errors before allowing preview
    if (Object.keys(errors).length > 0) {
      // Show first error
      const firstError = Object.values(errors)[0]
      toast.error(firstError)
      return
    }
    setShowPreview(true)
  }

  const handleSubmit = async () => {
    // Final validation
    const finalErrors = validateForm(form)
    if (Object.keys(finalErrors).length > 0) {
      toast.error(Object.values(finalErrors)[0])
      return
    }
    setLoading(true)
    try {
      await api.post('/leaves', form)
      toast.success('Leave request submitted successfully', {
        duration: 5000,
        action: {
          label: 'View Calendar',
          onClick: () => navigate('/my-leaves')
        }
      })
      // Clear draft on success
      localStorage.removeItem('applyLeaveDraft')
      setForm({
        leave_type_id: '',
        start_date: '',
        end_date: '',
        leave_reason: '',
        handover_to: '',
        handover_notes: '',
        is_half_day: false,
        half_day_type: '',
        contact_during_leave: '',
        leave_address: '',
      })
      navigate('/my-leaves')
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to submit leave request')
    } finally {
      setLoading(false)
    }
  }

  const halfDayLabel = form.half_day_type === 'morning' ? 'Morning' : form.half_day_type === 'afternoon' ? 'Afternoon' : ''

  return (
    <div className="w-full">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}>
        <div className="flex items-center gap-3 mb-6">
          <div className="h-9 w-9 rounded-lg bg-deep-100 flex items-center justify-center">
            <CalendarPlus size={18} className="text-deep-600" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-deep-600">Apply for Leave</h1>
            <p className="text-xs text-gray-500">Submit a new leave request</p>
          </div>
        </div>
      </motion.div>

      {balance.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {balance.map((b) => {
            const isSelected = form.leave_type_id == b.id
            const isExhausted = b.remaining <= 0
            const isLow = b.remaining > 0 && b.remaining <= 3
            const chipClass = isSelected
              ? 'bg-brand-50 border-brand-200 text-brand-700'
              : isExhausted
                ? 'bg-red-50 border-red-200 text-red-600'
                : isLow
                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                  : 'bg-white border-gray-100 text-gray-600'
            return (
              <div key={b.id} className={`px-3 py-1.5 rounded-md text-xs font-medium border ${chipClass}`}>
                {b.title}: <strong>{b.remaining}</strong>/{b.total} days
              </div>
            )
          })}
        </div>
      )}

      <Card>
        <form onSubmit={handlePreview} className="space-y-5">
          <Select
            label="Leave Type *"
            placeholder="Select leave type"
            value={form.leave_type_id}
            onChange={(e) => setForm({ ...form, leave_type_id: e.target.value })}
            options={leaveTypes.map((lt) => ({ value: lt.id, label: `${lt.title} (${lt.days} days)` }))}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Start Date *"
              type="date"
              value={form.start_date}
              onChange={(e) => handleStartDateChange(e.target.value)}
              min={new Date().toISOString().split('T')[0]}
            />
            <Input
              label={form.is_half_day ? 'Date (locked)' : 'End Date *'}
              type="date"
              value={form.end_date}
              onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              min={form.start_date || new Date().toISOString().split('T')[0]}
              disabled={form.is_half_day}
              className={form.is_half_day ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : ''}
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  id="half-day"
                  checked={form.is_half_day}
                  onChange={(e) => handleHalfDayToggle(e.target.checked)}
                  className="rounded border-gray-300 text-deep-600 focus:ring-brand-500"
                />
                <span className="text-xs font-medium text-deep-500">Half Day</span>
              </label>
              {diffDays > 0 && (
                <span className="text-xs text-deep-600 bg-brand-50 px-3 py-1.5 rounded-md">
                  <strong>{diffDays} day{diffDays > 1 ? 's' : ''}</strong>
                  {form.is_half_day && halfDayLabel && <span className="text-gray-500 ml-1">({halfDayLabel})</span>}
                  {remainingBalance !== undefined && (
                    <span className="text-gray-500 ml-2">· {remainingBalance} remaining</span>
                  )}
                </span>
              )}
            </div>

            {form.is_half_day && (
              <div className="flex items-center gap-4 pl-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="half_day_type"
                    value="morning"
                    checked={form.half_day_type === 'morning'}
                    onChange={(e) => setForm({ ...form, half_day_type: e.target.value })}
                    className="border-gray-300 text-deep-600 focus:ring-brand-500"
                  />
                  <Sun size={13} className="text-amber-500" />
                  <span className="text-xs font-medium text-deep-500">Morning</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="half_day_type"
                    value="afternoon"
                    checked={form.half_day_type === 'afternoon'}
                    onChange={(e) => setForm({ ...form, half_day_type: e.target.value })}
                    className="border-gray-300 text-deep-600 focus:ring-brand-500"
                  />
                  <Moon size={13} className="text-blue-500" />
                  <span className="text-xs font-medium text-deep-500">Afternoon</span>
                </label>
              </div>
            )}
          </div>

          <div>
            <label className="form-label mb-1.5">
              Reason for Leave *
            </label>
            <textarea
              value={form.leave_reason}
              onChange={(e) => setForm({ ...form, leave_reason: e.target.value })}
              rows={3}
              className="form-input"
              placeholder="e.g., Medical appointment, Family emergency"
            />
            {errors.leave_reason && <p className="text-xs text-red-500">{errors.leave_reason}</p>}
          </div>

          <div>
            <Select
              label="Handover To *"
              placeholder="Who is covering your work?"
              value={form.handover_to}
              onChange={(e) => setForm({ ...form, handover_to: e.target.value })}
              options={employees.filter(e => e.id !== null).map((emp) => ({
                value: emp.id,
                label: `${emp.name}${emp.employee_id ? ` (${emp.employee_id})` : ''}${emp.is_self ? ' — You' : emp.on_leave ? ' — On leave' : ''}`,
                disabled: Boolean(emp.is_self || emp.on_leave),
              }))}
            />
            {employees.some(e => e.on_leave) && (
              <p className="text-xs text-amber-600 mt-1">
                Staff marked “On leave” already have leave overlapping these dates and cannot be selected.
              </p>
            )}
            {errors.handover_to && <p className="text-xs text-red-500">{errors.handover_to}</p>}
            <label className="form-label mb-1.5 mt-3">
              Handover Notes (optional)
            </label>
            <textarea
              value={form.handover_notes}
              onChange={(e) => setForm({ ...form, handover_notes: e.target.value })}
              rows={2}
              className="form-input"
              placeholder="e.g., Please brief John on the pending client report."
            />
            {errors.handover_notes && <p className="text-xs text-red-500">{errors.handover_notes}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Contact Phone (optional)"
              type="tel"
              value={form.contact_during_leave}
              onChange={(e) => setForm({ ...form, contact_during_leave: e.target.value })}
              placeholder="e.g., +233 24 123 4567"
            />
            {errors.contact_during_leave && <p className="text-xs text-red-500">{errors.contact_during_leave}</p>}
            <div className="sm:col-span-2">
              <label className="form-label mb-1.5">
                Leave Address (optional)
              </label>
              <textarea
                value={form.leave_address}
                onChange={(e) => setForm({ ...form, leave_address: e.target.value })}
                rows={2}
                className="form-input"
                placeholder="e.g., Home address, Hotel name and address"
              />
              {errors.leave_address && <p className="text-xs text-red-500">{errors.leave_address}</p>}
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="submit" className="flex-1">
              <Eye size={14} />
              Preview & Submit
            </Button>
            <Button type="button" variant="outline" onClick={() => navigate('/my-leaves')} className="flex-1">
              Cancel
            </Button>
          </div>
        </form>
      </Card>

      {/* Preview Modal */}
      <Modal open={showPreview} onClose={() => setShowPreview(false)} title="Preview Leave Request" size="lg">
        <div className="space-y-4">
          <div className="bg-brand-50 rounded-lg p-4 flex items-center gap-3">
            <div className="h-12 w-12 rounded-full bg-deep-100 flex items-center justify-center text-lg font-bold text-deep-600">
              {selectedType?.title?.charAt(0) || '?'}
            </div>
            <div>
              <p className="text-sm font-bold text-deep-600">
                {selectedType?.title || 'Leave'}
                {form.is_half_day ? ` (Half Day - ${halfDayLabel})` : ''}
              </p>
              <p className="text-xs text-gray-500">{diffDays} day{diffDays > 1 ? 's' : ''} · {form.start_date}{!form.is_half_day ? ` - ${form.end_date}` : ''}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-gray-500">Date</p>
              <p className="font-medium text-deep-600">{form.start_date}</p>
            </div>
            {form.is_half_day ? (
              <div>
                <p className="text-xs text-gray-500">Period</p>
                <p className="font-medium text-deep-600">{halfDayLabel}</p>
              </div>
            ) : (
              <div>
                <p className="text-xs text-gray-500">End Date</p>
                <p className="font-medium text-deep-600">{form.end_date}</p>
              </div>
            )}
            <div>
              <p className="text-xs text-gray-500">Total Days</p>
              <p className="font-medium text-deep-600">{diffDays}</p>
            </div>
            {remainingBalance !== undefined && (
              <div>
                <p className="text-xs text-gray-500">Remaining Balance</p>
                <p className="font-medium text-deep-600">{remainingBalance} days</p>
              </div>
            )}
          </div>

          <div>
            <p className="text-xs text-gray-500 mb-1">Reason</p>
            <p className="text-sm text-deep-600 bg-gray-50 rounded-md p-3">{form.leave_reason}</p>
          </div>

          <div>
            <p className="text-xs text-gray-500 mb-1">Handover To</p>
            <p className="text-sm text-deep-600">{handoverEmp?.name || 'Selected employee'}</p>
            {form.handover_notes && (
              <p className="text-xs text-gray-500 mt-1 bg-gray-50 rounded-md p-2">{form.handover_notes}</p>
            )}
          </div>

          {form.contact_during_leave && (
            <div>
              <p className="text-xs text-gray-500 mb-1">Contact During Leave</p>
              <p className="text-sm text-deep-600">{form.contact_during_leave}</p>
            </div>
          )}

          {form.leave_address && (
            <div>
              <p className="text-xs text-gray-500 mb-1">Leave Address</p>
              <p className="text-sm text-deep-600">{form.leave_address}</p>
            </div>
          )}

          <div className="flex gap-3 pt-4 border-t border-gray-100">
            <Button onClick={handleSubmit} disabled={loading} className="flex-1">
              {loading ? (
                <span className="flex items-center gap-2">
                  <span className="h-3.5 w-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Submitting...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <CheckCircle size={14} />
                  Confirm & Submit
                </span>
              )}
            </Button>
            <Button type="button" variant="outline" onClick={() => setShowPreview(false)}>
              <Edit3 size={14} />
              Edit
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}