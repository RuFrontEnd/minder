using System.ComponentModel.DataAnnotations;

namespace Application.DTOs
{
    public class CreateUserRequest
    {
        public string Email { get; set; } = null!;
        public string Password { get; set; } = null!;

        public string FirstName { get; set; } = null!;
        public string LastName { get; set; } = null!;
    }

    public class LoginRequest
    {
        public string Email { get; set; } = null!;
        public string Password { get; set; } = null!;
    }

    public class ForgotPasswordRequest
    {
        [Required]
        [EmailAddress]
        public string Email { get; set; } = null!;
    }

    public class ResetPasswordRequest
    {
        [Required]
        public string Token { get; set; } = null!;

        [Required]
        [MinLength(6)]
        public string NewPassword { get; set; } = null!;
    }

    public class LoginResponse
    {
        public string Token { get; set; } = null!;

        public DateTime Expiration { get; set; }

        public class UserInfo
        {
            public Guid Id { get; set; }
            public string Email { get; set; } = null!;
        }
        public UserInfo User { get; set; } = null!;
    }
}
