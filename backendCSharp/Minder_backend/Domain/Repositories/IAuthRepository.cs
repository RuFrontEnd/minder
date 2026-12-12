using Domain.Entities;

namespace Domain.Repositories
{
    public interface IAuthRepository
    {
        Task<UserEntity> AddUserAsync(UserEntity user);
        Task<bool> ExsistAsync(string email);
        void Add(UserEntity user);
        Task SaveChangesAsync();
        Task<UserEntity?> GetUserAsync(string mail);
        Task<UserEntity?> GetUserByIdAsync(Guid userId);
        Task<UserEntity?> GetUserByVerificationTokenAsync(string token);
        Task<bool> HasValidPasswordResetTokenAsync(string tokenHash, DateTime now);
        Task<bool> ConsumePasswordResetTokenAsync(string tokenHash, string passwordHash, DateTime now);
        Task UpdateUserRefreshTokenAsync(Guid userId, string refreshToken, DateTime expiry);
        Task<(string, DateTime)?> GetUserRefreshTokenAsync(Guid userId);
        Task<UserEntity?> GetUserByRefreshTokenAsync(string refreshToken);
        Task RevokeRefreshTokenAsync(string refreshToken);
    }

}
