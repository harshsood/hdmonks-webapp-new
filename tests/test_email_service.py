import unittest
from unittest.mock import Mock

from backend.email_service import EmailService


class ContactInquiryNotificationTests(unittest.TestCase):
    def test_full_name_without_email_sends_only_admin_notification(self):
        service = EmailService()
        service.send_email = Mock(return_value=True)

        sent = service.send_contact_inquiry_notification({
            "full_name": "Demo User",
            "email": "",
            "phone": "9989989989",
            "company": "Snapping Turtles",
            "message": "Trademark registration enquiry for Snapping Turtles.",
        })

        self.assertTrue(sent)
        service.send_email.assert_called_once()
        args, kwargs = service.send_email.call_args
        self.assertEqual(args[0], service.admin_email)
        self.assertEqual(args[1], "New Contact Inquiry from Demo User")
        self.assertIn("Demo User", args[2])
        self.assertIn("Not provided", args[2])
        self.assertTrue(kwargs["is_html"])


if __name__ == "__main__":
    unittest.main()
