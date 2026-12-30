FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY backend/Volunteer/Volunteer.csproj backend/Volunteer/
RUN dotnet restore backend/Volunteer/Volunteer.csproj
COPY backend/Volunteer/ backend/Volunteer/
WORKDIR /src/backend/Volunteer
RUN dotnet publish -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app/publish .
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 10000
ENTRYPOINT ["dotnet", "Volunteer.dll"]
