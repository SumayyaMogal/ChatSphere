const nodemailer = require('nodemailer');

function createTransporter() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');

  if (!user || !pass) {
    const err = new Error('Gmail OTP is not configured');
    err.status = 503;
    err.publicMessage = 'Email OTP is not configured on the server';
    throw err;
  }

  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass }
  });
}

async function sendSignupOtp(email, otp) {
  const transporter = createTransporter();
  try {
    await transporter.sendMail({
      from: `"ChatSphere" <${process.env.GMAIL_USER?.trim()}>`,
      to: email,
      subject: 'Your ChatSphere verification code',
      text: `Your ChatSphere verification code is ${otp}. It expires in 10 minutes.`,
      html: `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#172033">
          <h2>Verify your ChatSphere account</h2>
          <p>Use this code to finish signing up:</p>
          <p style="font-size:28px;font-weight:800;letter-spacing:6px">${otp}</p>
          <p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
        </div>
      `
    });
  } catch (error) {
    if (error.code === 'EAUTH' || error.responseCode === 535) {
      const err = new Error('Gmail rejected the OTP sender credentials');
      err.status = 503;
      err.publicMessage = 'Gmail rejected the OTP sender. Use a Google App Password in GMAIL_APP_PASSWORD, not your normal Gmail password.';
      throw err;
    }
    throw error;
  }
}

module.exports = { sendSignupOtp };
